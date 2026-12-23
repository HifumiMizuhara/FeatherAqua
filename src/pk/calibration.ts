/**
 * 採血結果(実測E2濃度)によるPK曲線の校正。
 *
 * 参考: TransmtfTeam/Transmtf-HRT-Tracker の calibration.ts / personalModel.ts / mipd.ts。
 * 同プロジェクト (MIT, Copyright (c) 2025 Transmtf Team) を基にした翻案。詳細は LICENSE 参照。
 *
 * 校正は直交する 2 軸で構成される:
 *
 * 1. CalibrationModel (アルゴリズム)
 *    - 'ekf'         : 拡張カルマンフィルタ。振幅 θs と消失速度 θk の 2 パラメータを採血ごとに逐次学習。
 *    - 'ou-kalman'   : 対数比 ln(実測/予測) を Ornstein–Uhlenbeck 過程とみなすカルマンフィルタ(+RTS)。
 *    - 'hybrid-mipd' : 母集団 PK を事前分布とする頑健な MAP ベイズ個別化
 *                      (振幅・消失・吸収 + 任意のガウス過程残差補正)。
 *
 * 2. CalibrationMode (時間の扱い)
 *    - 'causal'        : 各時点はその時点までの採血だけで推定(過去は書き換わらない)
 *    - 'retrospective' : 全採血の最終推定(OU は RTS スムーザ)を曲線全体に適用
 *
 * いずれのモデルも、初回投与前の採血は内因性ベースラインとして扱い、
 * 薬剤由来分 (実測 − ベースライン) だけを学習し、出力時にベースラインを 1 回だけ足し戻す。
 */

import { EkfCalibrator } from './ekf';
import { MipdCalibrator } from './mipd';

export type CalibrationModel = 'ekf' | 'ou-kalman' | 'hybrid-mipd';
export type CalibrationMode = 'causal' | 'retrospective';

export const CALIBRATION_MODELS: readonly CalibrationModel[] = ['ekf', 'ou-kalman', 'hybrid-mipd'];

export function isCalibrationModel(v: unknown): v is CalibrationModel {
  return v === 'ekf' || v === 'ou-kalman' || v === 'hybrid-mipd';
}

export type LabAssay = 'lcms' | 'eclia' | 'other';

export interface LabBiomarkers {
  t?: number;
  tUnit?: 'ng/dl' | 'nmol/l' | 'ng/ml';
  lh?: number;
  fsh?: number;
  shbg?: number;
  prl?: number;
  e1?: number;
  alt?: number;
  ast?: number;
}

export interface LabResult {
  id: string;
  timeH: number;
  concValue: number;
  unit: 'pg/ml' | 'pmol/l';
  excluded?: boolean;
  assay?: LabAssay;
  note?: string;
  biomarkers?: LabBiomarkers;
}

const PMOL_PER_PG = 3.671;

export function convertToPgMl(val: number, unit: 'pg/ml' | 'pmol/l'): number {
  return unit === 'pg/ml' ? val : val / PMOL_PER_PG;
}

/** 個別化 E2 曲線の上限 (pg/mL)。本家と同じ */
export const E2_CEILING_PGML = 5000;

/**
 * 校正モデルが参照する母集団 PK モデル。
 * eta = [ln 振幅, ln 消失速度スケール, ln 吸収速度スケール] (0 で母集団値)。
 */
export interface DrugModel {
  /** 薬剤由来 E2 (pg/mL)。ベースラインは含まない */
  drugE2At(tH: number, eta?: readonly number[]): number;
  /** 最初の E2 系投与時刻 (なければ +∞) */
  firstDoseH: number;
}

/**
 * 採血ごとの扱い:
 * - baseline : 初回投与前 → 内因性ベースラインとして使用
 * - fit      : 学習に使用
 * - outlier  : 学習に使用したが外れ値として重みを下げた
 * - skipped  : 予測がほぼ 0 / 差が大きすぎる等で不使用
 */
export type LabRole = 'baseline' | 'fit' | 'outlier' | 'skipped';

export interface LabDiagnostic {
  id: string;
  timeH: number;
  observedPgMl: number;
  rawPredPgMl: number;
  role: LabRole;
  /** 校正に使用されたか (baseline / fit / outlier) */
  used: boolean;
}

export interface CalibEstimate {
  /** 曲線形状に適用する対数スケールパラメータ [ln s, ln k, ln a] */
  eta: [number, number, number];
  /** 内因性ベースライン (pg/mL) */
  baseline: number;
  /** 校正後の E2 中心線 (pg/mL, ベースライン込み) */
  center: number;
  ci95: [number, number];
  ci68: [number, number];
}

/** UI 表示用のモデル固有サマリ */
export type CalibrationSummary =
  | {
      model: 'ekf';
      thetaS: number;
      thetaK: number;
      convergence: number;
      postDoseCount: number;
      baseline: number;
    }
  | {
      model: 'ou-kalman';
      activeCount: number;
      baseline: number;
    }
  | {
      model: 'hybrid-mipd';
      /** exp(η) = [振幅, 消失, 吸収] の倍率 */
      scales: [number, number, number];
      informationGain: number[];
      priorDominated: boolean[];
      nPostDose: number;
      converged: boolean;
      gpActive: boolean;
      baseline: number;
    };

export interface Calibrator {
  readonly model: CalibrationModel;
  readonly mode: CalibrationMode;
  readonly diagnostics: LabDiagnostic[];
  /** 学習(ベースライン除く)に使われた採血数 */
  readonly activeCount: number;
  estimateAt(tH: number): CalibEstimate;
  summary(): CalibrationSummary;
}

// ---------------------------------------------------------------------------
// 共通ヘルパ
// ---------------------------------------------------------------------------

export function clampCI(low: number, high: number, hardMax = E2_CEILING_PGML): [number, number] {
  const lo = Number.isFinite(low) ? Math.max(0, low) : 0;
  const hi = Number.isFinite(high) ? Math.max(lo, high) : lo;
  return [Math.min(lo, hardMax), Math.min(hi, hardMax)];
}

/**
 * 推定値を組み立てる。
 * center = baseline + drug·exp(centerShift)、CI = baseline + drug·exp(ciMid ± z·sd)。
 */
export function makeEstimate(
  eta: [number, number, number],
  drugPgMl: number,
  baseline: number,
  centerShift: number,
  ciMid: number,
  sd: number
): CalibEstimate {
  const d = Math.max(0, drugPgMl);
  const center = Math.min(baseline + d * Math.exp(centerShift), E2_CEILING_PGML);
  return {
    eta,
    baseline,
    center,
    ci95: clampCI(baseline + d * Math.exp(ciMid - 1.96 * sd), baseline + d * Math.exp(ciMid + 1.96 * sd)),
    ci68: clampCI(baseline + d * Math.exp(ciMid - sd), baseline + d * Math.exp(ciMid + sd)),
  };
}

/** 時刻順にソートした有効な採血 (pg/mL 換算済み) */
export function normalizeLabs(labs: LabResult[]): (LabResult & { obsPgMl: number })[] {
  return labs
    .map((l) => ({ ...l, obsPgMl: convertToPgMl(Number(l.concValue), l.unit) }))
    .filter((l) => Number.isFinite(l.timeH))
    .sort((a, b) => a.timeH - b.timeH);
}

/**
 * 初回投与前の採血によるベースラインの時系列。
 * at(t) は時刻 t までに得られた投与前採血の平均、final は全投与前採血の平均。
 */
export function buildBaselineTimeline(
  labs: { timeH: number; obsPgMl: number }[],
  firstDoseH: number
): { at: (tH: number) => number; final: number } {
  const steps: { t: number; mean: number }[] = [];
  let sum = 0;
  let n = 0;
  for (const l of labs) {
    if (!(l.timeH < firstDoseH) || !Number.isFinite(l.obsPgMl) || l.obsPgMl <= 0) continue;
    sum += l.obsPgMl;
    n += 1;
    steps.push({ t: l.timeH, mean: sum / n });
  }
  const final = n > 0 ? sum / n : 0;
  const at = (tH: number): number => {
    let ans = 0;
    for (const s of steps) {
      if (s.t <= tH) ans = s.mean;
      else break;
    }
    return ans;
  };
  return { at, final };
}

// ---------------------------------------------------------------------------
// OU-Kalman
// ---------------------------------------------------------------------------

export interface OUCalibParams {
  /** 観測ノイズ(対数スケールの標準偏差) */
  tau: number;
  /** 平均回帰速度 (1/h) */
  Theta: number;
  /** 拡散係数 (/√h) */
  sigma: number;
  /** 平均(対数比) */
  mu: number;
}

/** 本家と同じ既定値 (E2 アッセイ文献に基づく) */
export const OU_DEFAULT_PARAMS: OUCalibParams = {
  tau: 0.198,
  Theta: Math.LN2 / (7 * 24),
  sigma: 0.02,
  mu: 0.0,
};

const OU_EPS = 0.1;

interface OUNode {
  t: number;
  mPred: number;
  pPred: number;
  mFwd: number;
  pFwd: number;
  mSmooth: number;
  pSmooth: number;
}

/**
 * Ornstein–Uhlenbeck カルマンフィルタ (+RTS スムーザ)。
 * 本家は計算グリッド上で離散的に解くが、OU 過程は厳密に離散化できるため、
 * ここでは観測ノード間を解析的に補間して任意時刻の (m, P) を求める(結果は同一)。
 */
export class OUCalibrator implements Calibrator {
  readonly model = 'ou-kalman' as const;
  readonly mode: CalibrationMode;
  readonly diagnostics: LabDiagnostic[] = [];
  private nodes: OUNode[] = [];
  private params: OUCalibParams;
  private pInf: number;
  private dm: DrugModel;
  private baselineAt: (tH: number) => number;
  private finalBaseline: number;

  constructor(
    labs: LabResult[],
    dm: DrugModel,
    mode: CalibrationMode,
    params: OUCalibParams = OU_DEFAULT_PARAMS
  ) {
    this.mode = mode;
    this.params = params;
    this.dm = dm;
    const { tau, Theta, sigma, mu } = params;
    this.pInf = (sigma * sigma) / (2 * Theta);
    const tau2 = tau * tau;

    const sorted = normalizeLabs(labs);
    const bl = buildBaselineTimeline(sorted, dm.firstDoseH);
    this.finalBaseline = bl.final;
    // 因果: その時点で分かっていたベースライン / 遡及: 最終ベースライン
    this.baselineAt = mode === 'causal' ? bl.at : () => bl.final;

    const obsList: { t: number; z: number }[] = [];
    for (const lab of sorted) {
      const obs = lab.obsPgMl;
      const c0 = dm.drugE2At(lab.timeH);
      let role: LabRole = lab.timeH < dm.firstDoseH ? 'baseline' : 'skipped';
      if (role === 'skipped' && Number.isFinite(obs) && obs > 0) {
        const obsDrug = obs - Math.max(0, this.baselineAt(lab.timeH));
        if (Number.isFinite(obsDrug) && obsDrug > OU_EPS && Number.isFinite(c0) && c0 >= OU_EPS) {
          const z = Math.log(obsDrug) - Math.log(Math.max(c0, OU_EPS));
          if (Number.isFinite(z) && Math.abs(z) <= 3.5) {
            obsList.push({ t: lab.timeH, z });
            role = 'fit';
          }
        }
      }
      this.diagnostics.push({
        id: lab.id,
        timeH: lab.timeH,
        observedPgMl: obs,
        rawPredPgMl: c0,
        role,
        used: role !== 'skipped',
      });
    }

    // 前向きフィルタ (同時刻の観測は連続して更新)
    let m = mu;
    let p = this.pInf;
    let prevT = -Infinity;
    for (const o of obsList) {
      if (Number.isFinite(prevT) && o.t > prevT) {
        const phi = Math.exp(-Theta * (o.t - prevT));
        m = mu + phi * (m - mu);
        p = phi * phi * p + this.pInf * (1 - phi * phi);
      }
      const last = this.nodes[this.nodes.length - 1];
      const sameTime = last && last.t === o.t;
      const mPred = sameTime ? last.mPred : m;
      const pPred = sameTime ? last.pPred : p;
      const k = p / (p + tau2);
      m = m + k * (o.z - m);
      p = (1 - k) * p;
      const node: OUNode = { t: o.t, mPred, pPred, mFwd: m, pFwd: Math.max(p, 1e-12), mSmooth: m, pSmooth: Math.max(p, 1e-12) };
      if (sameTime) this.nodes[this.nodes.length - 1] = node;
      else this.nodes.push(node);
      prevT = o.t;
    }

    // RTS 後ろ向きスムーザ
    if (mode === 'retrospective') {
      for (let i = this.nodes.length - 2; i >= 0; i--) {
        const cur = this.nodes[i];
        const next = this.nodes[i + 1];
        const phi = Math.exp(-Theta * (next.t - cur.t));
        const gain = next.pPred > 1e-12 ? (cur.pFwd * phi) / next.pPred : 0;
        cur.mSmooth = cur.mFwd + gain * (next.mSmooth - next.mPred);
        cur.pSmooth = Math.max(cur.pFwd + gain * gain * (next.pSmooth - next.pPred), 1e-9);
      }
    }
  }

  get activeCount(): number {
    return this.diagnostics.filter((d) => d.role === 'fit').length;
  }

  /** 時刻 tH における対数比 x(t) の推定 (平均 m, 分散 P) */
  logRatioAt(tH: number): { m: number; P: number } {
    const { Theta, mu } = this.params;
    const nodes = this.nodes;
    if (nodes.length === 0) return { m: mu, P: this.pInf };

    // tH 以前で最後の観測ノード
    let lo = -1;
    let hi = nodes.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (nodes[mid].t <= tH) lo = mid;
      else hi = mid - 1;
    }
    const k = lo;

    let mF: number;
    let pF: number;
    if (k < 0) {
      mF = mu;
      pF = this.pInf;
    } else {
      const phi = Math.exp(-Theta * (tH - nodes[k].t));
      mF = mu + phi * (nodes[k].mFwd - mu);
      pF = phi * phi * nodes[k].pFwd + this.pInf * (1 - phi * phi);
      if (tH === nodes[k].t) {
        mF = nodes[k].mFwd;
        pF = nodes[k].pFwd;
      }
    }

    if (this.mode === 'causal') return { m: mF, P: pF };

    if (k >= 0 && tH === nodes[k].t) return { m: nodes[k].mSmooth, P: nodes[k].pSmooth };
    const next = nodes[k + 1];
    if (!next) return { m: mF, P: pF };
    const phiN = Math.exp(-Theta * (next.t - tH));
    const pPredN = phiN * phiN * pF + this.pInf * (1 - phiN * phiN);
    const mPredN = mu + phiN * (mF - mu);
    const gain = pPredN > 1e-12 ? (pF * phiN) / pPredN : 0;
    return {
      m: mF + gain * (next.mSmooth - mPredN),
      P: Math.max(pF + gain * gain * (next.pSmooth - pPredN), 1e-9),
    };
  }

  estimateAt(tH: number): CalibEstimate {
    const baseline = Math.max(0, this.baselineAt(tH));
    const c0 = Math.max(this.dm.drugE2At(tH), OU_EPS);
    const { m, P } = this.logRatioAt(tH);
    // 中心線は対数正規の平均 exp(m + P/2) (本家と同じ)
    return makeEstimate([0, 0, 0], c0, baseline, m + 0.5 * P, m, Math.sqrt(Math.max(0, P)));
  }

  summary(): CalibrationSummary {
    return { model: 'ou-kalman', activeCount: this.activeCount, baseline: this.finalBaseline };
  }
}

// ---------------------------------------------------------------------------
// ファクトリ
// ---------------------------------------------------------------------------

export function createCalibrator(
  model: CalibrationModel,
  mode: CalibrationMode,
  labs: LabResult[],
  dm: DrugModel
): Calibrator {
  switch (model) {
    case 'ou-kalman':
      return new OUCalibrator(labs, dm, mode);
    case 'hybrid-mipd':
      return new MipdCalibrator(labs, dm, mode);
    case 'ekf':
    default:
      return new EkfCalibrator(labs, dm, mode);
  }
}
