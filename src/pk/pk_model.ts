/**
 * Pharmacokinetic (PK) Simulation Model for Featherline and Transfem GAHT.
 * Direct, bit-accurate TypeScript port of pk_model.py.
 * 
 * Supports routes:
 * 1. Sublingual (dual-pathway Bateman with modern LC-MS/MS calibration)
 * 2. Oral (flip-flop first-pass hepatic metabolism with estrone-sulfate delayed reservoir)
 * 3. Transdermal Patches (zero-order continuous delivery OR total-content fallback)
 * 4. Transdermal Gels (skin-depot absorption with Järvinen area scaling)
 * 5. Intramuscular / Subcutaneous Injections (two-part depot absorption -> esterase cleavage -> clearance)
 * 6. Cyproterone Acetate (oral kinetics with 38h terminal half-life)
 */

import { DoseEvent, RouteBreakdown, SimPoint } from '../types';

// ==============================================================================
// Molecular Weights and Conversion Factors
// ==============================================================================

export const MOLECULAR_WEIGHTS: Record<string, number> = {
  // Estrogens
  E2: 272.38,   // 17β-Estradiol
  EV: 356.50,   // Estradiol Valerate
  EB: 376.50,   // Estradiol Benzoate
  EC: 396.58,   // Estradiol Cypionate
  EN: 384.56,   // Estradiol Enanthate
  EU: 440.66,   // Estradiol Undecylate
  // Androgens
  T: 288.42,    // Testosterone
  TC: 412.61,   // Testosterone Cypionate
  TE: 400.59,   // Testosterone Enanthate
  TU: 456.70,   // Testosterone Undecanoate
  // Anti-androgens
  CPA: 416.94,  // Cyproterone Acetate
  BICA: 430.37, // Bicalutamide
};

export function toActiveFactor(compound: string, hormone = 'ESTRADIOL'): number {
  const comp = compound.toUpperCase();
  const parent = hormone === 'ESTRADIOL' ? 'E2' : 'T';
  if (comp === parent) return 1.0;
  const mwComp = MOLECULAR_WEIGHTS[comp];
  const mwParent = MOLECULAR_WEIGHTS[parent];
  if (!mwComp || !mwParent) return 1.0;
  return mwParent / mwComp;
}

// ==============================================================================
// Core Pharmacokinetic Parameters
// ==============================================================================

export const CorePK = {
  // Estradiol
  vdPerKgE2: 2.0,           // L/kg (Düsterberg 1985)
  kClearE2: 0.41,           // h^-1 (median of 11 IV trials)
  kClearInjectionE2: 0.041, // h^-1 (injection tail clearance factor = k_clear / 10)

  // Testosterone
  vdPerKgT: 2.0,
  kClearT: 0.60,
  kClearInjectionT: 0.030,

  // Cyproterone Acetate (CPA)
  vdPerKgCpa: 13.0,         // L/kg
  kClearCpa: 0.0182,        // h^-1 (terminal t1/2 ≈ 38 h)
  fOralCpa: 0.88,           // Oral bioavailability ~88%
  kaCpa: 0.60,              // Oral absorption rate
};

export const SublingualTiers = {
  QUICK: 0.005,    // ~2 min hold
  CASUAL: 0.015,   // ~5 min casual hold
  STANDARD: 0.038, // ~10 min standard hold
  STRICT: 0.065,   // ~15-20 min strict hold
  FEATHERLINE_CATALOG: 0.080,

  fromTierIndex(idx: number): number {
    const mapping: Record<number, number> = {
      0: SublingualTiers.QUICK,
      1: SublingualTiers.CASUAL,
      2: SublingualTiers.STANDARD,
      3: SublingualTiers.STRICT,
    };
    return mapping[idx] ?? SublingualTiers.STANDARD;
  },
};

export interface DepotParam {
  frac_fast: number;
  k1_fast: number;
  k1_slow: number;
  k2: number;
  f: number;
  k3: number;
}

export const DEPOT_PARAMS_E2: Record<string, DepotParam> = {
  EB: { frac_fast: 0.90, k1_fast: 0.144, k1_slow: 0.114, k2: 0.09, f: 0.078, k3: 0.041 },
  EV: { frac_fast: 0.40, k1_fast: 0.0216, k1_slow: 0.0138, k2: 0.07, f: 0.078, k3: 0.041 },
  EC: { frac_fast: 0.229164549, k1_fast: 0.005035046, k1_slow: 0.004510574, k2: 0.045, f: 0.078, k3: 0.041 },
  EN: { frac_fast: 0.05, k1_fast: 0.001, k1_slow: 0.005, k2: 0.015, f: 0.078, k3: 0.041 },
  EU: { frac_fast: 0.00, k1_fast: 0.00082, k1_slow: 0.00082, k2: 2.0, f: 0.542, k3: 0.41 },
};

// ==============================================================================
// Closed-Form Analytical Compartmental Equations
// ==============================================================================

export function bateman(
  doseMg: number,
  bioavailability: number,
  ka: number,
  ke: number,
  tau: number
): number {
  if (tau <= 0.0 || doseMg <= 0.0 || bioavailability <= 0.0 || ka <= 0.0 || ke <= 0.0) {
    return 0.0;
  }
  if (Math.abs(ka - ke) < 1e-9) {
    return doseMg * bioavailability * ka * tau * Math.exp(-ke * tau);
  }
  return (
    (doseMg * bioavailability * ka / (ka - ke)) *
    (Math.exp(-ke * tau) - Math.exp(-ka * tau))
  );
}

export function analytic3c(
  tau: number,
  doseMg: number,
  bioavailability: number,
  k1: number,
  k2: number,
  k3: number
): number {
  if (tau <= 0.0 || doseMg <= 0.0 || bioavailability <= 0.0 || k1 <= 0.0 || k2 <= 0.0 || k3 <= 0.0) {
    return 0.0;
  }

  const tol = 1e-7;
  const scaled = doseMg * bioavailability;

  const k1_eq_k2 = Math.abs(k1 - k2) < tol;
  const k1_eq_k3 = Math.abs(k1 - k3) < tol;
  const k2_eq_k3 = Math.abs(k2 - k3) < tol;

  // All three rates equal
  if (k1_eq_k2 && k1_eq_k3) {
    return scaled * k1 * k1 * tau * tau * 0.5 * Math.exp(-k1 * tau);
  }

  // k2 == k3 != k1
  if (k2_eq_k3) {
    const delta = k1 - k2;
    if (Math.abs(delta) > tol) {
      return (
        (scaled * k1 * k2 * (Math.exp(-k1 * tau) + Math.exp(-k2 * tau) * (delta * tau - 1.0))) /
        (delta * delta)
      );
    }
  }

  // k1 == k2 != k3
  if (k1_eq_k2) {
    const delta = k1 - k3;
    if (Math.abs(delta) > tol) {
      return (
        (scaled * k1 * k1 * (Math.exp(-k3 * tau) - Math.exp(-k1 * tau) * (1.0 + delta * tau))) /
        (delta * delta)
      );
    }
  }

  // k1 == k3 != k2
  if (k1_eq_k3) {
    const delta = k2 - k1;
    if (Math.abs(delta) > tol) {
      return (
        (scaled * k1 * k2 * (Math.exp(-k2 * tau) + Math.exp(-k1 * tau) * (delta * tau - 1.0))) /
        (delta * delta)
      );
    }
  }

  // Distinct rates
  const k1k2 = k1 - k2;
  const k1k3 = k1 - k3;
  const k2k3 = k2 - k3;
  const term1 = Math.exp(-k1 * tau) / (k1k2 * k1k3);
  const term2 = Math.exp(-k2 * tau) / (-k1k2 * k2k3);
  const term3 = Math.exp(-k3 * tau) / (k1k3 * k2k3);
  const val = scaled * k1 * k2 * (term1 + term2 + term3);
  return Math.max(0.0, val);
}

// ==============================================================================
// Normalization & Helpers
// ==============================================================================

export function normalizeRoute(rawRoute: string): string {
  const r = (rawRoute || '').trim().toLowerCase();
  if (r === 'sublingual' || r === 'sl') return 'sublingual';
  if (r === 'oral' || r === 'swallow' || r === 'po') return 'oral';
  if (['patchapply', 'patch_apply', 'patch_on', 'patchon', 'patch'].includes(r)) return 'patchApply';
  if (['patchremove', 'patch_remove', 'patch_off', 'patchoff'].includes(r)) return 'patchRemove';
  if (['gel', 'transdermal_gel', 'transdermalgel'].includes(r)) return 'gel';
  if (['injection', 'im', 'sc', 'subcutaneous', 'intramuscular'].includes(r)) return 'injection';
  return r;
}

export function getPatchInstanceId(event: DoseEvent): string {
  return String(event.extras?.patchInstanceId ?? event.id);
}

export function getPatchRemovalFor(event: DoseEvent): string | null {
  const val = event.extras?.patchRemovalFor;
  return val != null ? String(val) : null;
}

export function findPatchRemoval(
  applyEvent: DoseEvent,
  allEvents: DoseEvent[]
): DoseEvent | null {
  const applyId = getPatchInstanceId(applyEvent);
  let bestTargeted: DoseEvent | null = null;
  let bestTargetedTime = Infinity;
  let bestLegacy: DoseEvent | null = null;
  let bestLegacyTime = Infinity;

  for (const ev of allEvents) {
    const normR = normalizeRoute(ev.route);
    if (normR !== 'patchRemove') continue;
    const target = getPatchRemovalFor(ev);
    if (target != null) {
      if (ev.timeH < applyEvent.timeH) continue;
      if (target === applyId && ev.timeH < bestTargetedTime) {
        bestTargeted = ev;
        bestTargetedTime = ev.timeH;
      }
    } else {
      if (ev.timeH <= applyEvent.timeH) continue;
      if (ev.timeH < bestLegacyTime) {
        bestLegacy = ev;
        bestLegacyTime = ev.timeH;
      }
    }
  }

  return bestTargeted ?? bestLegacy;
}

// ==============================================================================
// Route Amount Calculations
// ==============================================================================

export function calcSublingualAmount(
  event: DoseEvent,
  tau: number,
  default1mg15min = true
): number {
  if (tau < 0.0 || event.doseMG <= 0.0) return 0.0;

  const activeE2Factor = toActiveFactor(event.ester, 'ESTRADIOL');
  const e2DoseMg = event.doseMG * activeE2Factor;
  const extras = event.extras || {};

  let theta: number;
  if (extras.sublingualTheta !== undefined && extras.sublingualTheta !== null) {
    const rawTheta = Number(extras.sublingualTheta);
    theta = rawTheta > 0.08 ? rawTheta * 0.35 : rawTheta;
  } else if (extras.sublingualTier !== undefined && extras.sublingualTier !== null) {
    theta = SublingualTiers.fromTierIndex(Number(extras.sublingualTier));
  } else if (default1mg15min && Math.abs(event.doseMG - 1.0) < 1e-4) {
    theta = SublingualTiers.STRICT;
  } else {
    theta = SublingualTiers.STANDARD;
  }

  theta = Math.max(0.0, Math.min(1.0, theta));

  const kAbsFast = 1.8;
  const kElimFast = 1.2;
  const kAbsSlow = 0.045;
  const kClear = CorePK.kClearE2;

  const fFast = 1.0;
  const recycled = theta < 1.0 ? 0.004 / (1.0 - theta) : 0.0;
  const fSlow = 0.030 + recycled;

  const doseFast = e2DoseMg * theta;
  const doseSlow = e2DoseMg * (1.0 - theta);

  const amtFast = bateman(doseFast, fFast, kAbsFast, kElimFast, tau);
  const amtSlow = bateman(doseSlow, fSlow, kAbsSlow, kClear, tau);
  return amtFast + amtSlow;
}

export function calcOralAmount(event: DoseEvent, tau: number): number {
  if (tau < 0.0 || event.doseMG <= 0.0) return 0.0;
  const activeFactor = toActiveFactor(event.ester, 'ESTRADIOL');
  const e2DoseMg = event.doseMG * activeFactor;
  const ka = 0.045;
  const fOral = 0.030;
  const ke = CorePK.kClearE2;
  return bateman(e2DoseMg, fOral, ka, ke, tau);
}

export function calcPatchAmount(
  event: DoseEvent,
  allEvents: DoseEvent[],
  tau: number
): number {
  if (tau < 0.0) return 0.0;

  const removeEvent = findPatchRemoval(event, allEvents);
  const wearH = removeEvent ? removeEvent.timeH - event.timeH : Infinity;
  const kClear = CorePK.kClearE2;

  const releaseUgDay = Number(event.extras?.releaseRateUGPerDay ?? 0.0);
  if (releaseUgDay > 0.0) {
    const rateMgH = releaseUgDay / 24000.0;
    if (tau <= wearH) {
      return (rateMgH / kClear) * (1.0 - Math.exp(-kClear * tau));
    } else {
      const amtAtRemoval = (rateMgH / kClear) * (1.0 - Math.exp(-kClear * wearH));
      return amtAtRemoval * Math.exp(-kClear * (tau - wearH));
    }
  } else {
    const doseMg = event.doseMG;
    if (doseMg <= 0.0) return 0.0;
    const kaFallback = 0.0035;
    if (tau <= wearH) {
      return bateman(doseMg, 1.0, kaFallback, kClear, tau);
    } else {
      const amtAtRemoval = bateman(doseMg, 1.0, kaFallback, kClear, wearH);
      return amtAtRemoval * Math.exp(-kClear * (tau - wearH));
    }
  }
}

export function calcGelAmount(event: DoseEvent, tau: number): number {
  if (tau < 0.0 || event.doseMG <= 0.0) return 0.0;

  const ka = 0.04;
  const fMax = 0.060;
  const ke = CorePK.kClearE2;

  const areaCm2 = Number(event.extras?.areaCm2 ?? 750.0);
  let f = fMax;
  if (areaCm2 > 0 && Math.abs(areaCm2 - 750.0) > 1e-4) {
    f = fMax * Math.max(0.1, 1.0 - 0.31 * Math.log(areaCm2 / 750.0));
  }

  const activeFactor = toActiveFactor(event.ester, 'ESTRADIOL');
  const doseE2Mg = event.doseMG * activeFactor;
  return bateman(doseE2Mg, f, ka, ke, tau);
}

export function calcInjectionAmount(event: DoseEvent, tau: number): number {
  if (tau < 0.0 || event.doseMG <= 0.0) return 0.0;

  const ester = event.ester.toUpperCase();
  const depot = DEPOT_PARAMS_E2[ester];
  if (!depot) return 0.0;

  const activeFactor = toActiveFactor(ester, 'ESTRADIOL');
  const doseE2Mg = event.doseMG * activeFactor;

  const fracFast = depot.frac_fast;
  const k1Fast = depot.k1_fast;
  const k1Slow = depot.k1_slow;
  const k2 = depot.k2;
  const f = depot.f;
  const k3 = depot.k3;

  const amtFast = analytic3c(tau, doseE2Mg * fracFast, f, k1Fast, k2, k3);
  const amtSlow = analytic3c(tau, doseE2Mg * (1.0 - fracFast), f, k1Slow, k2, k3);
  return amtFast + amtSlow;
}

export function calcCpaAmount(event: DoseEvent, tau: number): number {
  if (tau < 0.0 || event.doseMG <= 0.0) return 0.0;
  return bateman(event.doseMG, CorePK.fOralCpa, CorePK.kaCpa, CorePK.kClearCpa, tau);
}

export function calcEventAmount(
  event: DoseEvent,
  allEvents: DoseEvent[],
  tH: number,
  default1mg15min = true,
  routeScales?: Record<string, number>
): number {
  const tau = tH - event.timeH;
  if (tau < 0.0) return 0.0;

  const normR = normalizeRoute(event.route);
  const scale = routeScales?.[normR] ?? 1.0;

  let amt = 0.0;
  if (normR === 'sublingual') {
    amt = calcSublingualAmount(event, tau, default1mg15min);
  } else if (normR === 'oral') {
    amt = calcOralAmount(event, tau);
  } else if (normR === 'patchApply') {
    amt = calcPatchAmount(event, allEvents, tau);
  } else if (normR === 'gel') {
    amt = calcGelAmount(event, tau);
  } else if (normR === 'injection') {
    amt = calcInjectionAmount(event, tau);
  }

  return amt * scale;
}

// ==============================================================================
// PkSimulator Class
// ==============================================================================

const E2_ESTERS = new Set(['E2', 'EV', 'EB', 'EC', 'EN', 'EU']);

export class PkSimulator {
  events: DoseEvent[];
  default1mg15min: boolean;
  routeScales: Record<string, number>;

  constructor(
    events: DoseEvent[],
    default1mg15min = true,
    routeScales?: Record<string, number>
  ) {
    this.events = [...events].sort((a, b) => a.timeH - b.timeH);
    this.default1mg15min = default1mg15min;
    this.routeScales = routeScales || {};
  }

  getWeight(tH: number): number {
    if (this.events.length === 0) return 60.0;
    let weight = this.events[0].weightKG || 60.0;
    for (const e of this.events) {
      if (e.timeH <= tH) {
        weight = e.weightKG || weight;
      } else {
        break;
      }
    }
    return weight || 60.0;
  }

  concentrationAt(tH: number): number {
    let totalAmtMg = 0.0;
    for (const e of this.events) {
      const normR = normalizeRoute(e.route);
      if (E2_ESTERS.has(e.ester.toUpperCase()) && normR !== 'patchRemove') {
        totalAmtMg += calcEventAmount(
          e,
          this.events,
          tH,
          this.default1mg15min,
          this.routeScales
        );
      }
    }
    const weight = this.getWeight(tH);
    const vdMl = CorePK.vdPerKgE2 * weight * 1000.0;
    return (totalAmtMg * 1e9) / vdMl;
  }

  cpaConcentrationAt(tH: number): number {
    let totalAmtMg = 0.0;
    for (const e of this.events) {
      if (e.ester.toUpperCase() === 'CPA') {
        const tau = tH - e.timeH;
        totalAmtMg += calcCpaAmount(e, tau);
      }
    }
    const weight = this.getWeight(tH);
    const vdMl = CorePK.vdPerKgCpa * weight * 1000.0;
    return (totalAmtMg * 1e6) / vdMl;
  }

  breakdownAt(tH: number): RouteBreakdown {
    const routeAmts: Record<string, number> = {
      injection: 0.0,
      patch: 0.0,
      gel: 0.0,
      oral: 0.0,
      sublingual: 0.0,
    };

    for (const e of this.events) {
      const normR = normalizeRoute(e.route);
      if (!E2_ESTERS.has(e.ester.toUpperCase()) || normR === 'patchRemove') {
        continue;
      }
      const amt = calcEventAmount(
        e,
        this.events,
        tH,
        this.default1mg15min,
        this.routeScales
      );
      if (normR === 'injection') {
        routeAmts.injection += amt;
      } else if (normR === 'patchApply') {
        routeAmts.patch += amt;
      } else if (normR === 'gel') {
        routeAmts.gel += amt;
      } else if (normR === 'oral') {
        routeAmts.oral += amt;
      } else if (normR === 'sublingual') {
        routeAmts.sublingual += amt;
      }
    }

    const weight = this.getWeight(tH);
    const vdMl = CorePK.vdPerKgE2 * weight * 1000.0;
    const scale = 1e9 / vdMl;

    const totalC = (
      routeAmts.injection +
      routeAmts.patch +
      routeAmts.gel +
      routeAmts.oral +
      routeAmts.sublingual
    ) * scale;

    return {
      total_pg_ml: totalC,
      injection_pg_ml: routeAmts.injection * scale,
      patch_pg_ml: routeAmts.patch * scale,
      gel_pg_ml: routeAmts.gel * scale,
      oral_pg_ml: routeAmts.oral * scale,
      sublingual_pg_ml: routeAmts.sublingual * scale,
      cpa_ng_ml: this.cpaConcentrationAt(tH),
    };
  }

  simulateGrid(startH: number, endH: number, stepH = 0.1): SimPoint[] {
    const steps = Math.max(1, Math.ceil((endH - startH) / stepH)) + 1;
    const points: SimPoint[] = [];

    for (let i = 0; i < steps; i++) {
      const tH = Math.min(endH, startH + i * stepH);
      const bd = this.breakdownAt(tH);
      const timestampMs = Math.round(tH * 3600 * 1000);
      const date = new Date(timestampMs);
      
      points.push({
        timeH: tH,
        timestampMs,
        dateStr: date.toISOString(),
        e2Total: bd.total_pg_ml,
        cpa: bd.cpa_ng_ml,
        e2Injection: bd.injection_pg_ml,
        e2Patch: bd.patch_pg_ml,
        e2Gel: bd.gel_pg_ml,
        e2Oral: bd.oral_pg_ml,
        e2Sublingual: bd.sublingual_pg_ml,
      });
    }

    return points;
  }
}
