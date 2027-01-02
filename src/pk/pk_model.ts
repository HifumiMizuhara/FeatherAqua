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
import {
  createCalibrator,
  type Calibrator,
  type CalibEstimate,
  type CalibrationMode,
  type CalibrationModel,
  type DrugModel,
  type LabResult,
} from './calibration';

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

// Expiry stops delivery without changing the recorded patch status.
function patchDeliveryHours(event: DoseEvent, events: DoseEvent[]): number {
  const removal = findPatchRemoval(event, events);
  const removalH = removal ? removal.timeH - event.timeH : Infinity;
  const planned = Number(event.extras?.plannedWearHours);
  return planned > 0 ? Math.min(planned, removalH) : removalH;
}

export function calcPatchAmount(
  event: DoseEvent,
  allEvents: DoseEvent[],
  tau: number
): number {
  if (tau < 0.0) return 0.0;

  const wearH = patchDeliveryHours(event, allEvents);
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

export function isScrotalEvent(event: Pick<DoseEvent, 'extras'>): boolean {
  const site = event.extras?.gelSite ?? event.extras?.site;
  if (site == null) return false;
  if (typeof site === 'number' && site === 2) return true;
  const s = String(site).trim().toLowerCase();
  return s === '2' || s === 'scrotal' || s === 'genital' || s === 'scrotum' || s === '阴囊';
}

export function calcGelAmount(event: DoseEvent, tau: number): number {
  if (tau < 0.0 || event.doseMG <= 0.0) return 0.0;

  const ke = CorePK.kClearE2;
  const isScrotal = isScrotalEvent(event);

  let ka = 0.04;
  let fMax = 0.060;
  let refArea = 750.0;
  let minClamp = 0.1;

  if (isScrotal) {
    ka = 0.08;
    fMax = 0.24; // 4x baseline bioavailability
    refArea = 50.0;
    minClamp = 0.2;
  }

  const rawArea = event.extras?.areaCm2 ?? event.extras?.areaCM2 ?? refArea;
  const areaCm2 = Number(rawArea);
  let f = fMax;

  if (areaCm2 > 0 && Math.abs(areaCm2 - refArea) > 1e-4) {
    f = fMax * Math.max(minClamp, 1.0 - 0.31 * Math.log(areaCm2 / refArea));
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

interface CompiledE2Event {
  timeH: number;
  normRoute: 'sublingual' | 'oral' | 'patchApply' | 'gel' | 'injection';
  scale: number;
  // Sublingual precomputed params
  slDoseFast: number;
  slDoseSlow: number;
  slFSlow: number;
  // Oral / Gel / Patch / Injection shared E2 dose or rate
  e2DoseMg: number;
  // Gel precomputed params
  gelF: number;
  gelKa: number;
  // Patch precomputed params
  patchWearH: number;
  patchReleaseUgDay: number;
  // Injection precomputed params
  depot: DepotParam | null;
}

interface CompiledCpaEvent {
  timeH: number;
  doseMG: number;
}

interface WeightPoint {
  timeH: number;
  weightKG: number;
}

function unwrapEvent(e: DoseEvent): DoseEvent {
  const extras = e.extras ? { ...e.extras } : undefined;
  return {
    id: e.id,
    route: e.route,
    ester: e.ester,
    timeH: Number(e.timeH),
    doseMG: Number(e.doseMG),
    weightKG: Number(e.weightKG),
    extras,
  };
}

/**
 * 1 イベントの中枢コンパートメント E2 量 (mg)。
 * kS: 消失速度定数のスケール、aS: 吸収速度定数のスケール (校正モデル EKF / MIPD 用)。
 * kS = aS = 1 のとき母集団モデルと完全に一致する。
 * 本家同様、ゲルとゼロ次放出パッチには吸収スケールを掛けない。
 */
function evalCompiledE2Event(ev: CompiledE2Event, tH: number, kS = 1.0, aS = 1.0): number {
  const tau = tH - ev.timeH;
  if (tau <= 0.0) return 0.0;

  let amt = 0.0;
  const r = ev.normRoute;
  const kClear = CorePK.kClearE2 * kS;

  if (r === 'sublingual') {
    if (tau > 1000.0) return 0.0;
    const amtFast = tau < 50.0 ? bateman(ev.slDoseFast, 1.0, 1.8 * aS, 1.2 * kS, tau) : 0.0;
    const amtSlow = bateman(ev.slDoseSlow, ev.slFSlow, 0.045 * aS, kClear, tau);
    amt = amtFast + amtSlow;
  } else if (r === 'oral') {
    if (tau > 1000.0) return 0.0;
    amt = bateman(ev.e2DoseMg, 0.030, 0.045 * aS, kClear, tau);
  } else if (r === 'patchApply') {
    const wearH = ev.patchWearH;
    if (ev.patchReleaseUgDay > 0.0) {
      const rateMgH = ev.patchReleaseUgDay / 24000.0;
      if (tau <= wearH) {
        amt = (rateMgH / kClear) * (1.0 - Math.exp(-kClear * tau));
      } else {
        const postRemoveTau = tau - wearH;
        if (postRemoveTau > 200.0) return 0.0;
        const amtAtRemoval = (rateMgH / kClear) * (1.0 - Math.exp(-kClear * wearH));
        amt = amtAtRemoval * Math.exp(-kClear * postRemoveTau);
      }
    } else {
      if (ev.e2DoseMg <= 0.0) return 0.0;
      const kaFallback = 0.0035 * aS;
      if (tau <= wearH) {
        amt = bateman(ev.e2DoseMg, 1.0, kaFallback, kClear, tau);
      } else {
        const postRemoveTau = tau - wearH;
        if (postRemoveTau > 200.0) return 0.0;
        const amtAtRemoval = bateman(ev.e2DoseMg, 1.0, kaFallback, kClear, wearH);
        amt = amtAtRemoval * Math.exp(-kClear * postRemoveTau);
      }
    }
  } else if (r === 'gel') {
    if (tau > 1200.0) return 0.0;
    amt = bateman(ev.e2DoseMg, ev.gelF, ev.gelKa, kClear, tau);
  } else if (r === 'injection') {
    const depot = ev.depot;
    if (!depot || ev.e2DoseMg <= 0.0) return 0.0;
    const fracFast = depot.frac_fast;
    const k3 = depot.k3 * kS;
    const amtFast = analytic3c(tau, ev.e2DoseMg * fracFast, depot.f, depot.k1_fast * aS, depot.k2, k3);
    const amtSlow = analytic3c(tau, ev.e2DoseMg * (1.0 - fracFast), depot.f, depot.k1_slow * aS, depot.k2, k3);
    amt = amtFast + amtSlow;
  }

  return amt * ev.scale;
}

export class PkSimulator {
  events: DoseEvent[];
  default1mg15min: boolean;
  routeScales: Record<string, number>;
  private compiledE2: CompiledE2Event[];
  private compiledCpa: CompiledCpaEvent[];
  private weightPoints: WeightPoint[];
  private calibration: Calibrator | null = null;
  private calibrationSteps: number[] = [];
  private estCacheT = NaN;
  private estCache: CalibEstimate | null = null;

  constructor(
    events: DoseEvent[],
    default1mg15min = true,
    routeScales?: Record<string, number>
  ) {
    // Unwrap any Vue reactive Proxy objects into plain JS objects
    this.events = events.map(unwrapEvent).sort((a, b) => a.timeH - b.timeH);
    this.default1mg15min = default1mg15min;
    this.routeScales = routeScales ? { ...routeScales } : {};

    this.compiledE2 = [];
    this.compiledCpa = [];
    this.weightPoints = [];

    for (const e of this.events) {
      this.weightPoints.push({
        timeH: e.timeH,
        weightKG: e.weightKG || 60.0,
      });

      const esterUpper = (e.ester || '').toUpperCase();
      if (esterUpper === 'CPA') {
        if (e.doseMG > 0.0) {
          this.compiledCpa.push({
            timeH: e.timeH,
            doseMG: e.doseMG,
          });
        }
      }

      const normR = normalizeRoute(e.route);
      if (
        E2_ESTERS.has(esterUpper) &&
        (normR === 'sublingual' ||
          normR === 'oral' ||
          normR === 'patchApply' ||
          normR === 'gel' ||
          normR === 'injection')
      ) {
        const activeFactor = toActiveFactor(esterUpper, 'ESTRADIOL');
        const e2DoseMg = e.doseMG * activeFactor;
        const extras = e.extras || {};
        const scale = this.routeScales[normR] ?? 1.0;

        let slDoseFast = 0.0;
        let slDoseSlow = 0.0;
        let slFSlow = 0.0;
        if (normR === 'sublingual' && e.doseMG > 0.0) {
          let theta: number;
          if (extras.sublingualTheta !== undefined && extras.sublingualTheta !== null) {
            const rawTheta = Number(extras.sublingualTheta);
            theta = rawTheta > 0.08 ? rawTheta * 0.35 : rawTheta;
          } else if (extras.sublingualTier !== undefined && extras.sublingualTier !== null) {
            theta = SublingualTiers.fromTierIndex(Number(extras.sublingualTier));
          } else if (this.default1mg15min && Math.abs(e.doseMG - 1.0) < 1e-4) {
            theta = SublingualTiers.STRICT;
          } else {
            theta = SublingualTiers.STANDARD;
          }
          theta = Math.max(0.0, Math.min(1.0, theta));
          const recycled = theta < 1.0 ? 0.004 / (1.0 - theta) : 0.0;
          slFSlow = 0.030 + recycled;
          slDoseFast = e2DoseMg * theta;
          slDoseSlow = e2DoseMg * (1.0 - theta);
        }

        let gelF = 0.060;
        let gelKa = 0.04;
        if (normR === 'gel' && e.doseMG > 0.0) {
          const isScrotal = isScrotalEvent(e);
          let fMax = 0.060;
          let refArea = 750.0;
          let minClamp = 0.1;
          if (isScrotal) {
            gelKa = 0.08;
            fMax = 0.24;
            refArea = 50.0;
            minClamp = 0.2;
          }
          const rawArea = extras.areaCm2 ?? extras.areaCM2 ?? refArea;
          const areaCm2 = Number(rawArea);
          gelF = fMax;
          if (areaCm2 > 0 && Math.abs(areaCm2 - refArea) > 1e-4) {
            gelF = fMax * Math.max(minClamp, 1.0 - 0.31 * Math.log(areaCm2 / refArea));
          }
        }

        let patchWearH = Infinity;
        let patchReleaseUgDay = 0.0;
        if (normR === 'patchApply') {
          patchWearH = patchDeliveryHours(e, this.events);
          patchReleaseUgDay = Number(extras.releaseRateUGPerDay ?? 0.0);
        }

        const depot = normR === 'injection' ? (DEPOT_PARAMS_E2[esterUpper] ?? null) : null;

        this.compiledE2.push({
          timeH: e.timeH,
          normRoute: normR,
          scale,
          slDoseFast,
          slDoseSlow,
          slFSlow,
          e2DoseMg: normR === 'patchApply' ? e.doseMG : e2DoseMg,
          gelF,
          gelKa,
          patchWearH,
          patchReleaseUgDay,
          depot,
        });
      }
    }
  }

  /** 校正モデルに渡す、母集団 PK モデル(η で個別化可能)の E2 薬剤由来濃度 */
  get drugModel(): DrugModel {
    return {
      drugE2At: (tH, eta) => this.drugConcentrationAt(tH, eta),
      firstDoseH: this.compiledE2.length > 0 ? this.compiledE2[0].timeH : Infinity,
    };
  }

  /** 採血結果で E2 曲線を校正する(labs が空なら校正解除) */
  setCalibration(labs: LabResult[], mode: CalibrationMode, model: CalibrationModel = 'ekf'): this {
    // 本家同様、投与後の採血が 1 件以上あるときだけ個人化曲線を使う
    // (投与前の採血だけでは PK 情報がなく、ベースラインも加算しない)
    const firstDoseH = this.drugModel.firstDoseH;
    const hasPostDose = labs.some(
      (l) => Number.isFinite(l.timeH) && l.timeH >= firstDoseH && Number(l.concValue) > 0
    );
    this.calibration = hasPostDose ? createCalibrator(model, mode, labs, this.drugModel) : null;
    this.calibrationSteps = this.calibration ? labs.map((l) => l.timeH).filter(Number.isFinite).sort((a, b) => a - b) : [];
    this.estCacheT = NaN;
    this.estCache = null;
    return this;
  }

  getCalibration(): Calibrator | null {
    return this.calibration;
  }

  /** 時刻 tH における校正推定 (校正なしなら null) */
  calibrationAt(tH: number): CalibEstimate | null {
    if (!this.calibration) return null;
    if (tH !== this.estCacheT) {
      this.estCache = this.calibration.estimateAt(tH);
      this.estCacheT = tH;
    }
    return this.estCache;
  }

  /** 時刻 tH における校正後/校正前の比 (校正なしなら 1) */
  calibrationFactorAt(tH: number): number {
    const est = this.calibrationAt(tH);
    if (!est) return 1.0;
    const raw = this.rawConcentrationAt(tH);
    return raw >= 0.1 ? est.center / raw : 1.0;
  }

  getWeight(tH: number): number {
    const pts = this.weightPoints;
    const len = pts.length;
    if (len === 0) return 60.0;
    let weight = pts[0].weightKG || 60.0;
    for (let i = 0; i < len; i++) {
      const p = pts[i];
      if (p.timeH <= tH) {
        weight = p.weightKG || weight;
      } else {
        break;
      }
    }
    return weight || 60.0;
  }

  concentrationAt(tH: number): number {
    const est = this.calibrationAt(tH);
    return est ? est.center : this.rawConcentrationAt(tH);
  }

  /** 校正前のモデル予測 (pg/mL) */
  rawConcentrationAt(tH: number): number {
    return this.drugConcentrationAt(tH);
  }

  /**
   * 薬剤由来 E2 (pg/mL)。eta = [ln 振幅, ln 消失速度, ln 吸収速度] で母集団パラメータを個別化する。
   * eta 省略時は母集団モデルそのもの。
   */
  drugConcentrationAt(tH: number, eta?: readonly number[]): number {
    const s = eta ? Math.exp(eta[0] ?? 0) : 1.0;
    const kS = eta ? Math.exp(eta[1] ?? 0) : 1.0;
    const aS = eta ? Math.exp(eta[2] ?? 0) : 1.0;
    let totalAmtMg = 0.0;
    const evs = this.compiledE2;
    const len = evs.length;
    for (let i = 0; i < len; i++) {
      const ev = evs[i];
      if (ev.timeH > tH) break;
      totalAmtMg += evalCompiledE2Event(ev, tH, kS, aS);
    }
    const weight = this.getWeight(tH);
    const vdMl = CorePK.vdPerKgE2 * weight * 1000.0;
    return Math.max(0, ((totalAmtMg * 1e9) / vdMl) * s);
  }

  cpaConcentrationAt(tH: number): number {
    let totalAmtMg = 0.0;
    const evs = this.compiledCpa;
    const len = evs.length;
    for (let i = 0; i < len; i++) {
      const ev = evs[i];
      const tau = tH - ev.timeH;
      if (tau < 0.0) break;
      if (tau > 2500.0) continue;
      totalAmtMg += bateman(ev.doseMG, CorePK.fOralCpa, CorePK.kaCpa, CorePK.kClearCpa, tau);
    }
    const weight = this.getWeight(tH);
    const vdMl = CorePK.vdPerKgCpa * weight * 1000.0;
    return (totalAmtMg * 1e6) / vdMl;
  }

  /**
   * Calculates the instantaneous rate of change dC/dt of Estradiol concentration (pg/(mL·h)) at time tH.
   * Positive (> 0): absorption phase / concentration rising.
   * Negative (< 0): elimination phase / concentration falling.
   * Zero (= 0): peak (Cmax), trough (Cmin), or steady plateau.
   */
  dCdtAt(tH: number, deltaH = 0.005): number {
    let t1 = Math.max(0, tH - deltaH);
    let t2 = tH + deltaH;
    // The calibrated curve steps at each lab result; a difference across the step is not a real rate.
    for (const h of this.calibrationSteps) {
      if (h <= t1 || h > t2) continue;
      if (h <= tH) t1 = h;
      else {
        t2 = h - 1e-6;
        break;
      }
    }
    const dt = t2 - t1;
    if (dt <= 0) return 0.0;
    const c1 = this.concentrationAt(t1);
    const c2 = this.concentrationAt(t2);
    return (c2 - c1) / dt;
  }

  breakdownAt(tH: number): RouteBreakdown {
    let injAmt = 0.0;
    let patchAmt = 0.0;
    let gelAmt = 0.0;
    let oralAmt = 0.0;
    let slAmt = 0.0;

    const est = this.calibrationAt(tH);
    const kS = est ? Math.exp(est.eta[1]) : 1.0;
    const aS = est ? Math.exp(est.eta[2]) : 1.0;

    const evs = this.compiledE2;
    const len = evs.length;
    for (let i = 0; i < len; i++) {
      const ev = evs[i];
      if (ev.timeH > tH) break;
      const amt = evalCompiledE2Event(ev, tH, kS, aS);
      const r = ev.normRoute;
      if (r === 'injection') {
        injAmt += amt;
      } else if (r === 'patchApply') {
        patchAmt += amt;
      } else if (r === 'gel') {
        gelAmt += amt;
      } else if (r === 'oral') {
        oralAmt += amt;
      } else if (r === 'sublingual') {
        slAmt += amt;
      }
    }

    const weight = this.getWeight(tH);
    const vdMl = CorePK.vdPerKgE2 * weight * 1000.0;
    const sumAmt = injAmt + patchAmt + gelAmt + oralAmt + slAmt;
    let scale = 1e9 / vdMl;
    let baseline = 0.0;
    let totalC = sumAmt * scale;
    if (est) {
      // 経路別の内訳は、薬剤由来の校正後濃度 (center - baseline) を経路の比率で按分する
      baseline = est.baseline;
      totalC = est.center;
      const drugC = Math.max(0, est.center - baseline);
      scale = sumAmt > 0 ? drugC / sumAmt : 0;
    }

    return {
      total_pg_ml: totalC,
      injection_pg_ml: injAmt * scale,
      patch_pg_ml: patchAmt * scale,
      gel_pg_ml: gelAmt * scale,
      oral_pg_ml: oralAmt * scale,
      sublingual_pg_ml: slAmt * scale,
      baseline_pg_ml: baseline,
      cpa_ng_ml: this.cpaConcentrationAt(tH),
    };
  }

  simulateGrid(startH: number, endH: number, stepH = 0.1): SimPoint[] {
    const steps = Math.max(1, Math.ceil((endH - startH) / stepH)) + 1;
    const points: SimPoint[] = new Array(steps);

    for (let i = 0; i < steps; i++) {
      const tH = Math.min(endH, startH + i * stepH);
      const bd = this.breakdownAt(tH);
      const est = this.calibrationAt(tH);
      const timestampMs = Math.round(tH * 3600 * 1000);
      const dcdt = this.dCdtAt(tH);
      
      points[i] = {
        timeH: tH,
        timestampMs,
        dateStr: '',
        e2Total: bd.total_pg_ml,
        cpa: bd.cpa_ng_ml,
        e2Injection: bd.injection_pg_ml,
        e2Patch: bd.patch_pg_ml,
        e2Gel: bd.gel_pg_ml,
        e2Oral: bd.oral_pg_ml,
        e2Sublingual: bd.sublingual_pg_ml,
        e2Dcdt: dcdt,
        e2Baseline: bd.baseline_pg_ml,
        e2Ci95Low: est ? est.ci95[0] : NaN,
        e2Ci95High: est ? est.ci95[1] : NaN,
        e2Ci68Low: est ? est.ci68[0] : NaN,
        e2Ci68High: est ? est.ci68[1] : NaN,
      };
    }

    return points;
  }
}
