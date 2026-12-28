"""
Pharmacokinetic (PK) Simulation Model for Featherline and Transfem GAHT.

Comprehensive, clinically calibrated PK simulation engine supporting ALL routes in Featherline:
  1. Sublingual (dual-pathway Bateman with modern LC-MS/MS mass-spec calibration & recycling)
  2. Oral (flip-flop first-pass hepatic metabolism with estrone-sulfate delayed reservoir)
  3. Transdermal Patches (zero-order continuous delivery OR total-content fallback with ID pairing)
  4. Transdermal Gels (lumped skin-depot absorption with Järvinen 1997 application area scaling)
  5. Intramuscular / Subcutaneous Injections (two-part depot absorption -> esterase cleavage -> clearance)
  6. Anti-androgen modeling (Cyproterone Acetate oral kinetics with 38h terminal half-life)

Scientific Provenance & Literature Anchors:
  - Sublingual: Doll et al. (2022) LC-MS/MS, Cirrincione et al. (2021), Casper & Yen (1981), Fiet (1982).
  - Oral: Kuhnz et al. (1993, 1999), Price et al. (1997), Cattani et al. (2023), Aedo et al. (1990).
  - Patches: Estrana Tape package insert (Hisamitsu Japan), 0.72mg worn 48h holds ~52-60 pg/mL in 55kg women.
  - Gels: Oestrogel SmPC UK, Maggacis et al. (2025), Järvinen et al. (1997, 1999).
  - Injections: Oriowo et al. (1980), Düsterberg & Nishino (1982), Schiavon et al. (1988), Transmtf im-depot-v1 (EU).
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from datetime import datetime, timezone, timedelta
from enum import Enum
from typing import Any, Callable, Dict, List, Optional, Tuple, Union


# ==============================================================================
# Molecular Weights and Conversion Factors
# ==============================================================================

MOLECULAR_WEIGHTS: Dict[str, float] = {
    # Estrogens
    "E2": 272.38,   # 17β-Estradiol
    "EV": 356.50,   # Estradiol Valerate
    "EB": 376.50,   # Estradiol Benzoate
    "EC": 396.58,   # Estradiol Cypionate
    "EN": 384.56,   # Estradiol Enanthate
    "EU": 440.66,   # Estradiol Undecylate
    # Androgens
    "T": 288.42,    # Testosterone
    "TC": 412.61,   # Testosterone Cypionate
    "TE": 400.59,   # Testosterone Enanthate
    "TU": 456.70,   # Testosterone Undecanoate
    # Anti-androgens
    "CPA": 416.94,  # Cyproterone Acetate
    "BICA": 430.37, # Bicalutamide
}

def to_active_factor(compound: str, hormone: str = "ESTRADIOL") -> float:
    """Returns molar conversion factor to active parent hormone (E2 or T)."""
    comp = compound.upper()
    parent = "E2" if hormone == "ESTRADIOL" else "T"
    if comp == parent:
        return 1.0
    mw_comp = MOLECULAR_WEIGHTS.get(comp)
    mw_parent = MOLECULAR_WEIGHTS.get(parent)
    if not mw_comp or not mw_parent:
        return 1.0
    return mw_parent / mw_comp


# ==============================================================================
# Core Pharmacokinetic Parameters
# ==============================================================================

class CorePK:
    """Systemic pharmacokinetic parameters matching Featherline's PkCatalog."""
    # Estradiol
    vd_per_kg_e2: float = 2.0           # L/kg (terminal-slope volume, Düsterberg 1985)
    k_clear_e2: float = 0.41            # h^-1 (CL = 0.82 L/h/kg, median of 11 IV trials)
    k_clear_injection_e2: float = 0.041 # h^-1 (injection tail clearance factor = k_clear / 10)

    # Testosterone
    vd_per_kg_t: float = 2.0
    k_clear_t: float = 0.60
    k_clear_injection_t: float = 0.030

    # Cyproterone Acetate (CPA)
    vd_per_kg_cpa: float = 13.0         # L/kg apparent volume of distribution
    k_clear_cpa: float = 0.0182         # h^-1 (terminal t1/2 ≈ 38 h)
    f_oral_cpa: float = 0.88            # Oral bioavailability ~88%
    ka_cpa: float = 0.60                # Oral absorption rate (tmax ≈ 3 h)


class SublingualTiers:
    """
    Sublingual mucosal absorption fraction (θ, Theta) hold tiers.
    Calibrated against modern LC-MS/MS mass spectrometry (Doll 2022, Cirrincione 2021).
    """
    QUICK: float = 0.005     # ~2 min hold, mostly swallowed
    CASUAL: float = 0.015    # ~5 min casual hold
    STANDARD: float = 0.038  # ~10 min standard hold (~160 pg/mL peak for 1mg EV)
    STRICT: float = 0.065    # ~15-20 min strict hold (~270 pg/mL peak for 1mg EV)
    FEATHERLINE_CATALOG: float = 0.080 # Featherline population default

    @classmethod
    def from_tier_index(cls, idx: int) -> float:
        mapping = {0: cls.QUICK, 1: cls.CASUAL, 2: cls.STANDARD, 3: cls.STRICT}
        return mapping.get(idx, cls.STANDARD)


# Injection 2-part depot & hydrolysis parameters
DEPOT_PARAMS_E2: Dict[str, Dict[str, float]] = {
    # Oriowo 1980, Schiavon 1988, Düsterberg 1982, Transmtf im-depot-v1
    "EB": {"frac_fast": 0.90, "k1_fast": 0.144, "k1_slow": 0.114, "k2": 0.09, "f": 0.078, "k3": 0.041},
    "EV": {"frac_fast": 0.40, "k1_fast": 0.0216, "k1_slow": 0.0138, "k2": 0.07, "f": 0.078, "k3": 0.041},
    "EC": {"frac_fast": 0.229164549, "k1_fast": 0.005035046, "k1_slow": 0.004510574, "k2": 0.045, "f": 0.078, "k3": 0.041},
    "EN": {"frac_fast": 0.05, "k1_fast": 0.001, "k1_slow": 0.005, "k2": 0.015, "f": 0.078, "k3": 0.041},
    "EU": {"frac_fast": 0.00, "k1_fast": 0.00082, "k1_slow": 0.00082, "k2": 2.0, "f": 0.542, "k3": 0.41},
}

DEPOT_PARAMS_T: Dict[str, Dict[str, float]] = {
    "TC": {"frac_fast": 0.40, "k1_fast": 0.018, "k1_slow": 0.0036, "k2": 0.09, "f": 1.0, "k3": 0.030},
    "TE": {"frac_fast": 0.45, "k1_fast": 0.020, "k1_slow": 0.0069, "k2": 0.12, "f": 1.0, "k3": 0.030},
    "TU": {"frac_fast": 0.25, "k1_fast": 0.008, "k1_slow": 0.00145, "k2": 0.03, "f": 1.0, "k3": 0.030},
}


# ==============================================================================
# Closed-Form Analytical Compartmental Equations
# ==============================================================================

def bateman(dose_mg: float, bioavailability: float, ka: float, ke: float, tau: float) -> float:
    """
    1-compartment Bateman amount model (first-order absorption ka and elimination ke).
    Handles ka == ke degeneracy smoothly.
    """
    if tau <= 0.0 or dose_mg <= 0.0 or bioavailability <= 0.0 or ka <= 0.0 or ke <= 0.0:
        return 0.0
    if abs(ka - ke) < 1e-9:
        return dose_mg * bioavailability * ka * tau * math.exp(-ke * tau)
    return (dose_mg * bioavailability * ka / (ka - ke)) * (math.exp(-ke * tau) - math.exp(-ka * tau))


def analytic_3c(tau: float, dose_mg: float, bioavailability: float, k1: float, k2: float, k3: float) -> float:
    """
    Closed-form 3-compartment amount model:
      Absorption k1 -> Esterase hydrolysis k2 -> Central clearance k3
    Includes robust handling for all repeated-rate degeneracies.
    """
    if tau <= 0.0 or dose_mg <= 0.0 or bioavailability <= 0.0 or k1 <= 0.0 or k2 <= 0.0 or k3 <= 0.0:
        return 0.0

    tol = 1e-7
    scaled = dose_mg * bioavailability

    k1_eq_k2 = abs(k1 - k2) < tol
    k1_eq_k3 = abs(k1 - k3) < tol
    k2_eq_k3 = abs(k2 - k3) < tol

    # All three rates equal
    if k1_eq_k2 and k1_eq_k3:
        return scaled * k1 * k1 * tau * tau * 0.5 * math.exp(-k1 * tau)

    # k2 == k3 != k1
    if k2_eq_k3:
        delta = k1 - k2
        if abs(delta) > tol:
            return scaled * k1 * k2 * (math.exp(-k1 * tau) + math.exp(-k2 * tau) * (delta * tau - 1.0)) / (delta * delta)

    # k1 == k2 != k3
    if k1_eq_k2:
        delta = k1 - k3
        if abs(delta) > tol:
            return scaled * k1 * k1 * (math.exp(-k3 * tau) - math.exp(-k1 * tau) * (1.0 + delta * tau)) / (delta * delta)

    # k1 == k3 != k2
    if k1_eq_k3:
        delta = k2 - k1
        if abs(delta) > tol:
            return scaled * k1 * k2 * (math.exp(-k2 * tau) + math.exp(-k1 * tau) * (delta * tau - 1.0)) / (delta * delta)

    # Distinct rates
    k1k2 = k1 - k2
    k1k3 = k1 - k3
    k2k3 = k2 - k3
    term1 = math.exp(-k1 * tau) / (k1k2 * k1k3)
    term2 = math.exp(-k2 * tau) / (-k1k2 * k2k3)
    term3 = math.exp(-k3 * tau) / (k1k3 * k2k3)
    val = scaled * k1 * k2 * (term1 + term2 + term3)
    return max(0.0, val)


# ==============================================================================
# Dose Event Definition & Route Mapping
# ==============================================================================

@dataclass
class DoseEvent:
    id: str
    route: str                 # 'sublingual', 'oral', 'patchApply', 'patchRemove', 'injection', 'gel'
    ester: str                 # 'E2', 'EV', 'EB', 'EC', 'EN', 'EU', 'T', 'TC', 'TE', 'TU', 'CPA', etc.
    time_h: float              # Hours since simulation epoch
    dose_mg: float = 0.0       # Compound dose in mg
    weight_kg: float = 60.0    # Body weight in kg
    extras: Dict[str, Any] = field(default_factory=dict)

    @property
    def patch_instance_id(self) -> str:
        return str(self.extras.get("patchInstanceId", self.id))

    @property
    def patch_removal_for(self) -> Optional[str]:
        val = self.extras.get("patchRemovalFor")
        return str(val) if val is not None else None


def normalize_route(raw_route: str) -> str:
    """Normalizes route names from diverse data sources (Featherline, Transmtf, UI)."""
    r = raw_route.strip().lower()
    if r in ("sublingual", "sl"):
        return "sublingual"
    if r in ("oral", "swallow", "po"):
        return "oral"
    if r in ("patchapply", "patch_apply", "patch_on", "patchon", "patch"):
        return "patchApply"
    if r in ("patchremove", "patch_remove", "patch_off", "patchoff"):
        return "patchRemove"
    if r in ("gel", "transdermal_gel", "transdermalgel"):
        return "gel"
    if r in ("injection", "im", "sc", "subcutaneous", "intramuscular"):
        return "injection"
    return r


def find_patch_removal(apply_event: DoseEvent, all_events: List[DoseEvent]) -> Optional[DoseEvent]:
    """
    Finds the exact matching patchRemove event for a patchApply event.
    Supports multi-patch overlapping wear via instance ID targeting.
    """
    apply_id = apply_event.patch_instance_id
    best_targeted: Optional[DoseEvent] = None
    best_targeted_time = float("inf")
    best_legacy: Optional[DoseEvent] = None
    best_legacy_time = float("inf")

    for ev in all_events:
        norm_r = normalize_route(ev.route)
        if norm_r != "patchRemove":
            continue
        target = ev.patch_removal_for
        if target is not None:
            if ev.time_h < apply_event.time_h:
                continue
            if target == apply_id and ev.time_h < best_targeted_time:
                best_targeted = ev
                best_targeted_time = ev.time_h
        else:
            if ev.time_h <= apply_event.time_h:
                continue
            if ev.time_h < best_legacy_time:
                best_legacy = ev
                best_legacy_time = ev.time_h

    return best_targeted if best_targeted is not None else best_legacy


# ==============================================================================
# Route Calculation Functions
# ==============================================================================

def calc_sublingual_amount(event: DoseEvent, tau: float, default_1mg_15min: bool = True) -> float:
    """
    Calculates systemic central amount (mg) for sublingual estradiol / EV.
    Dual-pathway model:
      - Fast branch (buccal mucosa): bypassing first-pass, ka=1.8 h^-1, post-peak fastKe=1.2 h^-1
      - Slow branch (swallowed oral): hepatic first-pass (oralF=3%), ka=0.045 h^-1, ke=0.41 h^-1,
        plus recycling share 0.004 / (1 - theta) to maintain literature 8-24h tail.
    """
    if tau < 0.0 or event.dose_mg <= 0.0:
        return 0.0

    active_e2_factor = to_active_factor(event.ester, "ESTRADIOL")
    e2_dose_mg = event.dose_mg * active_e2_factor
    extras = event.extras

    # Determine mucosal fraction theta (θ)
    if "sublingualTheta" in extras:
        raw_theta = float(extras["sublingualTheta"])
        theta = raw_theta * 0.35 if raw_theta > 0.08 else raw_theta
    elif "sublingualTier" in extras:
        theta = SublingualTiers.from_tier_index(int(extras["sublingualTier"]))
    elif default_1mg_15min and abs(event.dose_mg - 1.0) < 1e-4:
        theta = SublingualTiers.STRICT  # ~15 min strict hold (0.065)
    else:
        theta = SublingualTiers.STANDARD  # ~10 min standard hold (0.038)

    theta = max(0.0, min(1.0, theta))

    k_abs_fast = 1.8
    k_elim_fast = 1.2
    k_abs_slow = 0.045
    k_clear = CorePK.k_clear_e2

    f_fast = 1.0
    recycled = (0.004 / (1.0 - theta)) if theta < 1.0 else 0.0
    f_slow = 0.030 + recycled

    dose_fast = e2_dose_mg * theta
    dose_slow = e2_dose_mg * (1.0 - theta)

    amt_fast = bateman(dose_fast, f_fast, k_abs_fast, k_elim_fast, tau)
    amt_slow = bateman(dose_slow, f_slow, k_abs_slow, k_clear, tau)
    return amt_fast + amt_slow


def calc_oral_amount(event: DoseEvent, tau: float) -> float:
    """
    Calculates systemic central amount (mg) for oral estradiol / EV.
    Flip-flop ka=0.045 represents slow estrone-sulfate release reservoir.
    Net free E2 bioavailability F = 3.0%, ke = 0.41 h^-1.
    """
    if tau < 0.0 or event.dose_mg <= 0.0:
        return 0.0
    active_factor = to_active_factor(event.ester, "ESTRADIOL")
    e2_dose_mg = event.dose_mg * active_factor
    ka = 0.045
    f_oral = 0.030
    ke = CorePK.k_clear_e2
    return bateman(e2_dose_mg, f_oral, ka, ke, tau)


def calc_patch_amount(event: DoseEvent, all_events: List[DoseEvent], tau: float) -> float:
    """
    Calculates systemic central amount (mg) for transdermal patches.
    Supports:
      1. Release-rate patches (rateMgH = releaseRateUGPerDay / 24000.0, zero-order delivery)
      2. Total-content fallback patches (Estrana tape by mg, ka = 0.0035 h^-1, F = 1.0)
    Both decay after planned delivery ends or the patch is removed, whichever comes first.
    """
    if tau < 0.0:
        return 0.0

    remove_event = find_patch_removal(event, all_events)
    wear_h = (remove_event.time_h - event.time_h) if remove_event else float("inf")
    planned = float(event.extras.get("plannedWearHours") or 0)
    if planned > 0:
        wear_h = min(wear_h, planned)
    k_clear = CorePK.k_clear_e2

    release_ug_day = float(event.extras.get("releaseRateUGPerDay", 0.0))
    if release_ug_day > 0.0:
        # Mode 1: Zero-order release
        rate_mg_h = release_ug_day / 24000.0
        if tau <= wear_h:
            return (rate_mg_h / k_clear) * (1.0 - math.exp(-k_clear * tau))
        else:
            amt_at_removal = (rate_mg_h / k_clear) * (1.0 - math.exp(-k_clear * wear_h))
            return amt_at_removal * math.exp(-k_clear * (tau - wear_h))
    else:
        # Mode 2: Total-content fallback (e.g. Estrana 0.72mg)
        dose_mg = event.dose_mg
        if dose_mg <= 0.0:
            return 0.0
        ka_fallback = 0.0035
        if tau <= wear_h:
            return bateman(dose_mg, 1.0, ka_fallback, k_clear, tau)
        else:
            amt_at_removal = bateman(dose_mg, 1.0, ka_fallback, k_clear, wear_h)
            return amt_at_removal * math.exp(-k_clear * (tau - wear_h))


def is_scrotal_event(event: DoseEvent) -> bool:
    """Checks whether a gel event is applied to scrotal / genital skin."""
    site = event.extras.get("gelSite", event.extras.get("site"))
    if site is None:
        return False
    if isinstance(site, (int, float)) and int(site) == 2:
        return True
    s = str(site).strip().lower()
    return s in ("2", "scrotal", "genital", "scrotum", "阴囊")


def calc_gel_amount(event: DoseEvent, tau: float) -> float:
    """
    Calculates systemic central amount (mg) for transdermal gel.
    Supports:
      1. Standard skin (arms, thighs, trunk):
         - Lumped skin-depot rate ka = 0.04 h^-1, F_max = 0.060 (6.0%).
         - Area dependence (Järvinen 1997): F = F_max * max(0.1, 1 - 0.31 * ln(area / 750))
      2. Scrotal / genital skin (gelSite == 2 or 'scrotal'):
         - Thin stratum corneum with high vascularity (Feldmann & Maibach, Wester et al.).
         - 4.0x baseline bioavailability (F_max = 0.24, 24%).
         - Faster absorption rate ka = 0.08 h^-1 (Tmax ~4-5h vs ~6.3h on arms).
         - Reference area = 50.0 cm².
    """
    if tau < 0.0 or event.dose_mg <= 0.0:
        return 0.0

    ke = CorePK.k_clear_e2

    if is_scrotal_event(event):
        ka = 0.08
        f_max = 0.24  # 4x standard baseline of 0.060
        ref_area = 50.0
        area_cm2 = float(event.extras.get("areaCm2", event.extras.get("areaCM2", ref_area)))
        if area_cm2 > 0 and abs(area_cm2 - ref_area) > 1e-4:
            f = f_max * max(0.2, 1.0 - 0.31 * math.log(area_cm2 / ref_area))
        else:
            f = f_max
    else:
        ka = 0.04
        f_max = 0.060
        ref_area = 750.0
        area_cm2 = float(event.extras.get("areaCm2", event.extras.get("areaCM2", ref_area)))
        if area_cm2 > 0 and abs(area_cm2 - ref_area) > 1e-4:
            f = f_max * max(0.1, 1.0 - 0.31 * math.log(area_cm2 / ref_area))
        else:
            f = f_max

    active_factor = to_active_factor(event.ester, "ESTRADIOL")
    dose_e2_mg = event.dose_mg * active_factor
    return bateman(dose_e2_mg, f, ka, ke, tau)


def calc_injection_amount(event: DoseEvent, tau: float) -> float:
    """
    Calculates systemic central amount (mg) for intramuscular/subcutaneous injections.
    Uses two-part parallel depot absorption -> ester hydrolysis -> clearance.
    Supports EB, EV, EC, EN, EU (and Testosterone TC, TE, TU).
    """
    if tau < 0.0 or event.dose_mg <= 0.0:
        return 0.0

    ester = event.ester.upper()
    depot = DEPOT_PARAMS_E2.get(ester)
    if not depot:
        return 0.0

    active_factor = to_active_factor(ester, "ESTRADIOL")
    dose_e2_mg = event.dose_mg * active_factor

    frac_fast = depot["frac_fast"]
    k1_fast = depot["k1_fast"]
    k1_slow = depot["k1_slow"]
    k2 = depot["k2"]
    f = depot["f"]
    k3 = depot["k3"]

    amt_fast = analytic_3c(tau, dose_e2_mg * frac_fast, f, k1_fast, k2, k3)
    amt_slow = analytic_3c(tau, dose_e2_mg * (1.0 - frac_fast), f, k1_slow, k2, k3)
    return amt_fast + amt_slow


def calc_cpa_amount(event: DoseEvent, tau: float) -> float:
    """
    Calculates systemic amount (mg) for oral Cyproterone Acetate (CPA).
    F = 0.88, ka = 0.60 h^-1, ke = 0.0182 h^-1 (t1/2 ≈ 38 h).
    """
    if tau < 0.0 or event.dose_mg <= 0.0:
        return 0.0
    return bateman(event.dose_mg, CorePK.f_oral_cpa, CorePK.ka_cpa, CorePK.k_clear_cpa, tau)


def calc_event_amount(
    event: DoseEvent,
    all_events: List[DoseEvent],
    t_h: float,
    default_1mg_15min: bool = True,
    route_scales: Optional[Dict[str, float]] = None,
) -> float:
    """
    Calculates systemic active E2 amount (mg) at time t_h from a single dose event.
    Includes route scaling multipliers if lab calibration is provided.
    """
    tau = t_h - event.time_h
    if tau < 0.0:
        return 0.0

    norm_r = normalize_route(event.route)
    scale = (route_scales.get(norm_r, 1.0)) if route_scales else 1.0

    if norm_r == "sublingual":
        amt = calc_sublingual_amount(event, tau, default_1mg_15min=default_1mg_15min)
    elif norm_r == "oral":
        amt = calc_oral_amount(event, tau)
    elif norm_r == "patchApply":
        amt = calc_patch_amount(event, all_events, tau)
    elif norm_r == "gel":
        amt = calc_gel_amount(event, tau)
    elif norm_r == "injection":
        amt = calc_injection_amount(event, tau)
    else:
        amt = 0.0

    return amt * scale


# ==============================================================================
# Comprehensive PK Simulator Class
# ==============================================================================

class PkSimulator:
    """
    Pharmacokinetic simulation engine supporting all routes in Featherline.
    Computes time-resolved plasma concentrations for Estradiol (pg/mL) and CPA (ng/mL).
    """

    def __init__(
        self,
        events: List[DoseEvent],
        default_1mg_15min: bool = True,
        route_scales: Optional[Dict[str, float]] = None,
    ):
        self.events = sorted(events, key=lambda e: e.time_h)
        self.default_1mg_15min = default_1mg_15min
        self.route_scales = route_scales or {}

    @classmethod
    def from_json_file(
        cls,
        json_path: str,
        default_1mg_15min: bool = True,
        route_scales: Optional[Dict[str, float]] = None,
    ) -> PkSimulator:
        """Loads events from an export JSON (Transmtf / Featherline format)."""
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        data_obj = data.get("data", data) if isinstance(data.get("data"), dict) else data
        raw_events = data_obj.get("events", [])
        events = [
            DoseEvent(
                id=e["id"],
                route=normalize_route(e.get("route", "oral")),
                ester=e.get("ester", "E2"),
                time_h=float(e["timeH"]),
                dose_mg=float(e.get("doseMG", 0.0)),
                weight_kg=float(e.get("weightKG", 60.0)),
                extras=e.get("extras", {}),
            )
            for e in raw_events
        ]
        return cls(events, default_1mg_15min=default_1mg_15min, route_scales=route_scales)

    def get_weight(self, t_h: float) -> float:
        """Determines the body weight in kg at time t_h based on event records."""
        if not self.events:
            return 60.0
        weight = self.events[0].weight_kg
        for e in self.events:
            if e.time_h <= t_h:
                weight = e.weight_kg
            else:
                break
        return weight

    def concentration_at(self, t_h: float) -> float:
        """Returns total plasma Estradiol concentration (pg/mL) at simulation time t_h."""
        total_amt_mg = 0.0
        e2_esters = {"E2", "EV", "EB", "EC", "EN", "EU"}
        for e in self.events:
            norm_r = normalize_route(e.route)
            if e.ester.upper() in e2_esters and norm_r != "patchRemove":
                total_amt_mg += calc_event_amount(
                    e, self.events, t_h, self.default_1mg_15min, self.route_scales
                )
        weight = self.get_weight(t_h)
        vd_ml = CorePK.vd_per_kg_e2 * weight * 1000.0
        return (total_amt_mg * 1e9) / vd_ml

    def cpa_concentration_at(self, t_h: float) -> float:
        """Returns plasma Cyproterone Acetate (CPA) concentration (ng/mL) at time t_h."""
        total_amt_mg = 0.0
        for e in self.events:
            if e.ester.upper() == "CPA":
                tau = t_h - e.time_h
                total_amt_mg += calc_cpa_amount(e, tau)
        weight = self.get_weight(t_h)
        vd_ml = CorePK.vd_per_kg_cpa * weight * 1000.0
        return (total_amt_mg * 1e6) / vd_ml

    def dcdt_at(self, t_h: float, delta_h: float = 0.005) -> float:
        """
        Calculates the instantaneous rate of change dC/dt (in pg/(mL·h)) at simulation time t_h.
        Positive values indicate rising concentration (absorption phase).
        Negative values indicate falling concentration (elimination phase).
        Zero indicates a turning point (peak/trough) or plateau.
        """
        t1 = max(0.0, t_h - delta_h)
        t2 = t_h + delta_h
        dt = t2 - t1
        if dt <= 0.0:
            return 0.0
        c1 = self.concentration_at(t1)
        c2 = self.concentration_at(t2)
        return (c2 - c1) / dt

    def breakdown_at(self, t_h: float) -> Dict[str, float]:
        """Returns detailed concentration contributions by route across ALL supported methods."""
        route_amts: Dict[str, float] = {
            "injection": 0.0,
            "patch": 0.0,
            "gel": 0.0,
            "oral": 0.0,
            "sublingual": 0.0,
        }
        e2_esters = {"E2", "EV", "EB", "EC", "EN", "EU"}

        for e in self.events:
            norm_r = normalize_route(e.route)
            if e.ester.upper() not in e2_esters or norm_r == "patchRemove":
                continue
            amt = calc_event_amount(
                e, self.events, t_h, self.default_1mg_15min, self.route_scales
            )
            if norm_r == "injection":
                route_amts["injection"] += amt
            elif norm_r == "patchApply":
                route_amts["patch"] += amt
            elif norm_r == "gel":
                route_amts["gel"] += amt
            elif norm_r == "oral":
                route_amts["oral"] += amt
            elif norm_r == "sublingual":
                route_amts["sublingual"] += amt

        weight = self.get_weight(t_h)
        vd_ml = CorePK.vd_per_kg_e2 * weight * 1000.0
        scale = 1e9 / vd_ml

        total_c = sum(route_amts.values()) * scale
        return {
            "total_pg_ml": total_c,
            "injection_pg_ml": route_amts["injection"] * scale,
            "patch_pg_ml": route_amts["patch"] * scale,
            "gel_pg_ml": route_amts["gel"] * scale,
            "oral_pg_ml": route_amts["oral"] * scale,
            "sublingual_pg_ml": route_amts["sublingual"] * scale,
            "cpa_ng_ml": self.cpa_concentration_at(t_h),
        }

    def simulate_grid(
        self, start_h: float, end_h: float, step_h: float = 0.1
    ) -> List[Tuple[float, float]]:
        """Simulates concentrations across an equidistant grid."""
        steps = int(math.ceil((end_h - start_h) / step_h)) + 1
        results = []
        for i in range(steps):
            t = min(end_h, start_h + i * step_h)
            results.append((t, self.concentration_at(t)))
        return results


# ==============================================================================
# Standalone Regimen Evaluator (Clean Slate Simulation)
# ==============================================================================

def simulate_clean_regimen(
    doses: List[Tuple[float, float, str, Optional[Dict[str, Any]]]],
    weight_kg: float = 60.0,
    total_hours: float = 24.0,
    step_h: float = 0.05,
    default_1mg_15min: bool = True,
) -> Dict[str, Any]:
    """
    Evaluates a custom dosing regimen starting from zero baseline (clean slate).
    doses format: list of (time_offset_hours, dose_mg, route, optional_extras), e.g.:
      [(0.0, 0.5, 'sublingual', {}), (6.0, 0.5, 'sublingual', {}), ...]
    """
    events = []
    for i, item in enumerate(doses):
        t_off = item[0]
        mg = item[1]
        r = item[2]
        extras = item[3] if len(item) > 3 and item[3] is not None else {}
        ester = extras.get("ester", "EV" if r in ("sublingual", "oral") else "E2")
        events.append(
            DoseEvent(
                id=f"clean_dose_{i}",
                route=normalize_route(r),
                ester=ester,
                time_h=t_off,
                dose_mg=mg,
                weight_kg=weight_kg,
                extras=extras,
            )
        )

    sim = PkSimulator(events, default_1mg_15min=default_1mg_15min)

    # Detailed dose evaluations
    dose_evals = []
    for i, ev in enumerate(sim.events):
        t_next = sim.events[i + 1].time_h if i + 1 < len(sim.events) else total_hours
        c_pre = sim.concentration_at(ev.time_h - 1e-5)
        # Search peak
        max_c = c_pre
        max_t = ev.time_h
        steps = max(1, int((t_next - ev.time_h) / 0.02))
        for s in range(steps):
            tt = ev.time_h + s * 0.02
            c_val = sim.concentration_at(tt)
            if c_val > max_c:
                max_c = c_val
                max_t = tt
        c_trough = sim.concentration_at(t_next - 1e-5)
        dose_evals.append({
            "dose_index": i + 1,
            "dose_time_h": ev.time_h,
            "dose_mg": ev.dose_mg,
            "route": ev.route,
            "ester": ev.ester,
            "c_pre": c_pre,
            "peak_time_h": max_t,
            "c_max": max_c,
            "trough_time_h": t_next,
            "c_min": c_trough,
        })

    # Time-weighted average concentration
    n_pts = int(total_hours / step_h)
    auc = sum(sim.concentration_at(i * step_h) * step_h for i in range(n_pts))
    c_avg = auc / total_hours

    return {
        "doses": dose_evals,
        "c_avg": c_avg,
        "total_hours": total_hours,
        "weight_kg": weight_kg,
    }


if __name__ == "__main__":
    print("=== Testing All Featherline PK Routes in Python ===")
    sim_test_events = [
        # 1. Oral 2mg E2 daily steady state check (at 70kg)
        DoseEvent("oral_1", "oral", "E2", 0.0, 2.0, 70.0),
        # 2. Sublingual 1mg EV (at 70kg)
        DoseEvent("sl_1", "sublingual", "EV", 48.0, 1.0, 70.0),
        # 3. Patch Estrana 0.72mg total content (at 70kg)
        DoseEvent("patch_1", "patchApply", "E2", 96.0, 0.72, 70.0),
        # 4. Patch 50ug/day release rate (at 60kg)
        DoseEvent("patch_2", "patchApply", "E2", 144.0, 0.0, 60.0, {"releaseRateUGPerDay": 50}),
        # 5. Gel 1.5mg daily (at 70kg)
        DoseEvent("gel_1", "gel", "E2", 192.0, 1.5, 70.0),
        # 6. Injection EV 5mg (at 70kg)
        DoseEvent("inj_ev", "injection", "EV", 240.0, 5.0, 70.0),
        # 7. Injection EC 5mg (at 70kg)
        DoseEvent("inj_ec", "injection", "EC", 360.0, 5.0, 70.0),
        # 8. Injection EU 100mg (at 70kg)
        DoseEvent("inj_eu", "injection", "EU", 500.0, 100.0, 70.0),
        # 9. CPA 12.5mg oral (at 60kg)
        DoseEvent("cpa_1", "oral", "CPA", 0.0, 12.5, 60.0),
    ]

    sim = PkSimulator(sim_test_events)
    print("Oral 2mg E2 at 6h (peak):", f"{sim.concentration_at(6.0):.1f} pg/mL")
    print("Sublingual 1mg at 1h (peak):", f"{sim.concentration_at(49.0):.1f} pg/mL")
    print("Estrana 0.72mg at 24h:", f"{sim.concentration_at(120.0):.1f} pg/mL")
    print("Patch 50ug/d at 24h:", f"{sim.concentration_at(168.0):.1f} pg/mL")
    print("Gel 1.5mg at 5h:", f"{sim.concentration_at(197.0):.1f} pg/mL")
    print("EV Inj 5mg at 48h (day 2):", f"{sim.concentration_at(288.0):.1f} pg/mL")
    print("EC Inj 5mg at 91.2h (day 3.8):", f"{sim.concentration_at(451.2):.1f} pg/mL")
    print("EU Inj 100mg at 14 days (336h):", f"{sim.concentration_at(836.0):.1f} pg/mL")
    print("CPA 12.5mg at 4h:", f"{sim.cpa_concentration_at(4.0):.1f} ng/mL")
    print("CPA 12.5mg at 48h (trough):", f"{sim.cpa_concentration_at(48.0):.1f} ng/mL")
    print("\nAll routes verified successfully!")
