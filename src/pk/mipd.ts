/**
 * Hybrid Model-Informed Precision Dosing (Hybrid-MIPD)。
 *
 * 参考: TransmtfTeam/Transmtf-HRT-Tracker の mipd.ts (MIT, Copyright (c) 2025 Transmtf Team)。
 *
 * 端末内・本人データのみで行うベイズ個別化:
 *   1. 機構モデル  — このプロジェクトの母集団 PK エンジン (pk_model.ts)。
 *   2. 個別化      — 対数スケールのパラメータ η = [η_s 振幅, η_k 消失, η_a 吸収] を、
 *                    母集団事前分布つきの頑健な MAP 推定で求める。
 *                    Student-t 尤度 (IRLS) で外れ値に強く、Levenberg–Marquardt で解く。
 *                    モードでの Laplace 近似 (ヘッセ逆行列) でパラメータ不確かさを得る。
 *   3. 残差        — 本人の事後残差アンカー上の有界ガウス過程補正 (任意)。
 *
 * データ量に応じた振る舞い:
 *   • 投与後の採血 0 件 → 事後 = 事前 = 母集団曲線
 *   • 少数             → η は事前に縮小 (過学習しない)。priorDominated で未同定パラメータを示す
 *   • 多数             → η が個別化し、GP 残差補正も有効化
 */

import {
  buildBaselineTimeline,
  makeEstimate,
  normalizeLabs,
  type CalibEstimate,
  type CalibrationMode,
  type CalibrationSummary,
  type Calibrator,
  type DrugModel,
  type LabDiagnostic,
  type LabResult,
  type LabRole,
} from './calibration';

export interface MipdPrior {
  /** 各対数パラメータの事前 SD (個体間変動) [η_s, η_k, η_a] */
  omega: number[];
  /** 採血 1 件の残差 (対数) SD */
  sigmaLog: number;
  /** Student-t 自由度 */
  nu: number;
}

/** 本家と同じ既定値 (振幅 ω≈0.30、消失 ω≈0.35、吸収 ω≈0.50、σ_log≈0.30、ν=4) */
export const MIPD_DEFAULT_PRIOR: MipdPrior = {
  omega: [0.3, 0.35, 0.5],
  sigmaLog: 0.3,
  nu: 4,
};

const MIPD_EPS = 0.1;
const MIPD_JAC_STEP = 0.01;
const MIPD_LM_LAMBDA0 = 1e-3;
const MIPD_LM_FACTOR = 10;
const MIPD_MAX_ITER = 50;
const MIPD_REL_TOL = 1e-4;
const MIPD_SHRINK_THRESHOLD = 0.3;
/** 診断表示用: Student-t 重みがこれ未満の採血を「外れ値」と表示 (|z| ≳ 2.45) */
const MIPD_OUTLIER_WEIGHT = 0.5;

export interface GpResidualConfig {
  sigmaF: number;
  lengthScaleH: number;
  sigmaN: number;
  bound: number;
  minAnchors: number;
}

export const GP_RESIDUAL_DEFAULT: GpResidualConfig = {
  sigmaF: 0.2,
  lengthScaleH: 14 * 24,
  sigmaN: 0.15,
  bound: 0.7,
  minAnchors: 3,
};

// ---------------------------------------------------------------------------
// 小さな密行列の線形代数
// ---------------------------------------------------------------------------

function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    if (piv !== col) [M[piv], M[col]] = [M[col], M[piv]];
    const pivVal = M[col][col];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / pivVal;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array<number>(n);
  for (let i = 0; i < n; i++) x[i] = M[i][n] / M[i][i];
  return x;
}

function invertMatrix(A: number[][]): number[][] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    if (piv !== col) [M[piv], M[col]] = [M[col], M[piv]];
    const pivVal = M[col][col];
    for (let c = 0; c < 2 * n; c++) M[col][c] /= pivVal;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let c = 0; c < 2 * n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row.slice(n));
}

function identityScaled(diag: number[]): number[][] {
  return diag.map((d, i) => diag.map((_, j) => (i === j ? d : 0)));
}

// ---------------------------------------------------------------------------
// 層 2: 頑健 MAP 推定
// ---------------------------------------------------------------------------

export interface MipdAnchor {
  timeH: number;
  /** MAP 推定での log(実測薬剤 E2) − log(予測薬剤 E2) */
  logResidual: number;
  /** Student-t の頑健重み */
  weight: number;
}

export interface MipdFit {
  eta: number[];
  cov: number[][];
  baselinePGmL: number;
  nPostDose: number;
  posteriorSd: number[];
  informationGain: number[];
  priorDominated: boolean[];
  converged: boolean;
  iterations: number;
  anchors: MipdAnchor[];
  prior: MipdPrior;
}

function studentTWeight(z: number, nu: number): number {
  return (nu + 1) / (nu + z * z);
}

function studentTRho(z: number, nu: number): number {
  return (nu + 1) * Math.log1p((z * z) / nu);
}

type Obs = { timeH: number; yLog: number };

function logPred(dm: DrugModel, tH: number, eta: number[]): number {
  return Math.log(Math.max(dm.drugE2At(tH, eta), MIPD_EPS));
}

function mipdObjective(dm: DrugModel, obs: Obs[], eta: number[], prior: MipdPrior): number {
  let j = 0;
  for (const o of obs) {
    const z = (o.yLog - logPred(dm, o.timeH, eta)) / prior.sigmaLog;
    j += studentTRho(z, prior.nu);
  }
  for (let p = 0; p < eta.length; p++) {
    const w = eta[p] / prior.omega[p];
    j += w * w;
  }
  return j;
}

function jacobian(dm: DrugModel, obs: Obs[], eta: number[], yhat: number[]): number[][] {
  const np = eta.length;
  const J: number[][] = obs.map(() => new Array<number>(np).fill(0));
  for (let p = 0; p < np; p++) {
    const etaP = eta.slice();
    etaP[p] += MIPD_JAC_STEP;
    for (let i = 0; i < obs.length; i++) J[i][p] = (logPred(dm, obs[i].timeH, etaP) - yhat[i]) / MIPD_JAC_STEP;
  }
  return J;
}

/**
 * 本人の採血だけで個別パラメータを MAP 推定する。
 * cutoffTimeH 以前の採血のみ使用 (因果タイムライン用)。
 */
export function fitMipd(
  dm: DrugModel,
  labs: { timeH: number; obsPgMl: number }[],
  prior: MipdPrior = MIPD_DEFAULT_PRIOR,
  cutoffTimeH = Infinity
): MipdFit {
  const np = prior.omega.length;
  const visible = labs.filter((l) => l.timeH <= cutoffTimeH && Number.isFinite(l.obsPgMl) && l.obsPgMl > 0);
  const baselinePGmL = buildBaselineTimeline(visible, dm.firstDoseH).final;

  const obs: Obs[] = [];
  for (const lab of visible) {
    if (lab.timeH < dm.firstDoseH) continue;
    obs.push({ timeH: lab.timeH, yLog: Math.log(Math.max(lab.obsPgMl - baselinePGmL, MIPD_EPS)) });
  }

  const Omega2Inv = prior.omega.map((o) => 1 / (o * o));

  if (obs.length === 0) {
    return {
      eta: new Array<number>(np).fill(0),
      cov: identityScaled(prior.omega.map((o) => o * o)),
      baselinePGmL,
      nPostDose: 0,
      posteriorSd: [...prior.omega],
      informationGain: new Array<number>(np).fill(0),
      priorDominated: new Array<boolean>(np).fill(true),
      converged: true,
      iterations: 0,
      anchors: [],
      prior,
    };
  }

  const sig2 = prior.sigmaLog * prior.sigmaLog;
  let eta = new Array<number>(np).fill(0);
  let lambda = MIPD_LM_LAMBDA0;
  let obj = mipdObjective(dm, obs, eta, prior);
  let converged = false;
  let iter = 0;

  for (; iter < MIPD_MAX_ITER; iter++) {
    const yhat = obs.map((o) => logPred(dm, o.timeH, eta));
    const J = jacobian(dm, obs, eta, yhat);
    const resid = obs.map((o, i) => o.yLog - yhat[i]);
    const weights = resid.map((r) => studentTWeight(r / prior.sigmaLog, prior.nu));

    // 正規方程式: A = Σ w/σ² JᵀJ + Ω⁻¹ ; g = Σ w/σ² Jᵀr − Ω⁻¹η
    const A: number[][] = Array.from({ length: np }, () => new Array<number>(np).fill(0));
    const g = new Array<number>(np).fill(0);
    for (let i = 0; i < obs.length; i++) {
      const wi = weights[i] / sig2;
      for (let a = 0; a < np; a++) {
        g[a] += wi * J[i][a] * resid[i];
        for (let b = 0; b < np; b++) A[a][b] += wi * J[i][a] * J[i][b];
      }
    }
    for (let p = 0; p < np; p++) {
      A[p][p] += Omega2Inv[p];
      g[p] -= Omega2Inv[p] * eta[p];
    }

    let stepTaken = false;
    for (let tries = 0; tries < 12; tries++) {
      const Ad = A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) : v)));
      const delta = solveLinear(Ad, g);
      if (!delta) {
        lambda *= MIPD_LM_FACTOR;
        continue;
      }
      const etaTrial = eta.map((v, i) => v + delta[i]);
      const objTrial = mipdObjective(dm, obs, etaTrial, prior);
      if (objTrial < obj) {
        const relImprove = (obj - objTrial) / Math.max(Math.abs(obj), 1e-9);
        eta = etaTrial;
        obj = objTrial;
        lambda = Math.max(lambda / MIPD_LM_FACTOR, 1e-9);
        stepTaken = true;
        if (relImprove < MIPD_REL_TOL) converged = true;
        break;
      }
      lambda *= MIPD_LM_FACTOR;
    }
    if (!stepTaken) {
      converged = true;
      break;
    }
    if (converged) break;
  }

  // モードでの Laplace 近似 (減衰なし Gauss–Newton ヘッセ)
  const yhatF = obs.map((o) => logPred(dm, o.timeH, eta));
  const Jf = jacobian(dm, obs, eta, yhatF);
  const residF = obs.map((o, i) => o.yLog - yhatF[i]);
  const weightsF = residF.map((r) => studentTWeight(r / prior.sigmaLog, prior.nu));
  const Hess: number[][] = Array.from({ length: np }, () => new Array<number>(np).fill(0));
  for (let i = 0; i < obs.length; i++) {
    const wi = weightsF[i] / sig2;
    for (let a = 0; a < np; a++) for (let b = 0; b < np; b++) Hess[a][b] += wi * Jf[i][a] * Jf[i][b];
  }
  for (let p = 0; p < np; p++) Hess[p][p] += Omega2Inv[p];
  const cov = invertMatrix(Hess) ?? identityScaled(prior.omega.map((o) => o * o));

  const posteriorSd = new Array<number>(np);
  const informationGain = new Array<number>(np);
  const priorDominated = new Array<boolean>(np);
  for (let p = 0; p < np; p++) {
    const sd = Math.sqrt(Math.max(cov[p][p], 0));
    posteriorSd[p] = sd;
    informationGain[p] = Math.max(0, Math.min(1, 1 - sd / prior.omega[p]));
    priorDominated[p] = sd > (1 - MIPD_SHRINK_THRESHOLD) * prior.omega[p];
  }

  return {
    eta,
    cov,
    baselinePGmL,
    nPostDose: obs.length,
    posteriorSd,
    informationGain,
    priorDominated,
    converged,
    iterations: iter + 1,
    anchors: obs.map((o, i) => ({ timeH: o.timeH, logResidual: residF[i], weight: weightsF[i] })),
    prior,
  };
}

// ---------------------------------------------------------------------------
// 層 3: 有界ガウス過程による残差補正
// ---------------------------------------------------------------------------

function rbf(dt: number, sigmaF: number, ell: number): number {
  return sigmaF * sigmaF * Math.exp(-(dt * dt) / (2 * ell * ell));
}

/** 本人のアンカーに条件付けた GP 残差補正の平均・分散 (対数スケール) */
export function gpResidualPredict(
  anchors: MipdAnchor[],
  timeH: number,
  cfg: GpResidualConfig = GP_RESIDUAL_DEFAULT
): { mean: number; var: number } {
  const pts = anchors.filter((a) => Number.isFinite(a.logResidual));
  if (pts.length < cfg.minAnchors) return { mean: 0, var: 0 };

  const n = pts.length;
  const sigmaF2 = cfg.sigmaF * cfg.sigmaF;
  const sigmaN2 = cfg.sigmaN * cfg.sigmaN;
  const Kn: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) Kn[i][j] = rbf(pts[i].timeH - pts[j].timeH, cfg.sigmaF, cfg.lengthScaleH);
    Kn[i][i] += sigmaN2 / Math.max(pts[i].weight, 1e-3);
  }

  const alpha = solveLinear(Kn, pts.map((p) => p.logResidual));
  if (!alpha) return { mean: 0, var: 0 };
  const kStar = pts.map((p) => rbf(timeH - p.timeH, cfg.sigmaF, cfg.lengthScaleH));
  let mean = 0;
  for (let i = 0; i < n; i++) mean += kStar[i] * alpha[i];

  const v = solveLinear(Kn, kStar);
  let varReduction = 0;
  if (v) for (let i = 0; i < n; i++) varReduction += kStar[i] * v[i];
  const variance = Math.max(0, Math.min(sigmaF2, sigmaF2 - varReduction));
  mean = Math.max(-cfg.bound, Math.min(cfg.bound, mean));
  return { mean, var: variance };
}

/**
 * GP の事前計算版。アンカーが固定なら Kn⁻¹r と Kn⁻¹ を 1 回だけ求めておき、
 * 曲線上の多数の点での評価を O(n) / O(n²) にする (結果は gpResidualPredict と同一)。
 */
class GpPredictor {
  private pts: MipdAnchor[];
  private alpha: number[] | null = null;
  private KnInv: number[][] | null = null;
  constructor(anchors: MipdAnchor[], private cfg: GpResidualConfig) {
    this.pts = anchors.filter((a) => Number.isFinite(a.logResidual));
    if (this.pts.length < cfg.minAnchors) return;
    const n = this.pts.length;
    const Kn: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) Kn[i][j] = rbf(this.pts[i].timeH - this.pts[j].timeH, cfg.sigmaF, cfg.lengthScaleH);
      Kn[i][i] += (cfg.sigmaN * cfg.sigmaN) / Math.max(this.pts[i].weight, 1e-3);
    }
    this.alpha = solveLinear(Kn, this.pts.map((p) => p.logResidual));
    this.KnInv = invertMatrix(Kn);
  }
  get active(): boolean {
    return this.alpha !== null;
  }
  predict(timeH: number): { mean: number; var: number } {
    if (!this.alpha) return { mean: 0, var: 0 };
    const { sigmaF, lengthScaleH, bound } = this.cfg;
    const n = this.pts.length;
    const kStar = this.pts.map((p) => rbf(timeH - p.timeH, sigmaF, lengthScaleH));
    let mean = 0;
    for (let i = 0; i < n; i++) mean += kStar[i] * this.alpha[i];
    let varReduction = 0;
    if (this.KnInv) {
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < n; j++) s += this.KnInv[i][j] * kStar[j];
        varReduction += kStar[i] * s;
      }
    }
    const sigmaF2 = sigmaF * sigmaF;
    return {
      mean: Math.max(-bound, Math.min(bound, mean)),
      var: Math.max(0, Math.min(sigmaF2, sigmaF2 - varReduction)),
    };
  }
}

// ---------------------------------------------------------------------------
// Calibrator 実装
// ---------------------------------------------------------------------------

interface FitSnapshot {
  timeH: number;
  fit: MipdFit;
  gp: GpPredictor;
}

export class MipdCalibrator implements Calibrator {
  readonly model = 'hybrid-mipd' as const;
  readonly mode: CalibrationMode;
  readonly diagnostics: LabDiagnostic[] = [];
  private timeline: FitSnapshot[];
  private final: FitSnapshot;
  private dm: DrugModel;

  constructor(
    labs: LabResult[],
    dm: DrugModel,
    mode: CalibrationMode,
    prior: MipdPrior = MIPD_DEFAULT_PRIOR,
    private gpConfig: GpResidualConfig | null = GP_RESIDUAL_DEFAULT
  ) {
    this.mode = mode;
    this.dm = dm;
    const sorted = normalizeLabs(labs);
    const snap = (timeH: number, fit: MipdFit): FitSnapshot => ({
      timeH,
      fit,
      gp: new GpPredictor(fit.anchors, gpConfig ?? { ...GP_RESIDUAL_DEFAULT, minAnchors: Infinity }),
    });

    const finalFit = fitMipd(dm, sorted, prior);
    this.final = snap(Infinity, finalFit);

    // 因果タイムライン: スナップショット k は k 件目までの採血のみで推定 (先頭は母集団事前)
    this.timeline = [];
    if (mode === 'causal') {
      this.timeline.push(snap(-Infinity, fitMipd(dm, [], prior)));
      for (let i = 0; i < sorted.length; i++) {
        if (i + 1 < sorted.length && sorted[i + 1].timeH === sorted[i].timeH) continue;
        this.timeline.push(snap(sorted[i].timeH, fitMipd(dm, sorted, prior, sorted[i].timeH)));
      }
    }

    const anchorByTime = new Map<number, MipdAnchor>();
    for (const a of finalFit.anchors) anchorByTime.set(a.timeH, a);
    for (const lab of sorted) {
      let role: LabRole;
      if (!(Number.isFinite(lab.obsPgMl) && lab.obsPgMl > 0)) role = 'skipped';
      else if (lab.timeH < dm.firstDoseH) role = 'baseline';
      else role = (anchorByTime.get(lab.timeH)?.weight ?? 1) < MIPD_OUTLIER_WEIGHT ? 'outlier' : 'fit';
      this.diagnostics.push({
        id: lab.id,
        timeH: lab.timeH,
        observedPgMl: lab.obsPgMl,
        rawPredPgMl: dm.drugE2At(lab.timeH),
        role,
        used: role !== 'skipped',
      });
    }
  }

  get activeCount(): number {
    return this.final.fit.nPostDose;
  }

  private snapshotAt(tH: number): FitSnapshot {
    const tl = this.timeline;
    if (tl.length === 0) return this.final;
    let lo = 0;
    let hi = tl.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tl[mid].timeH <= tH) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return tl[ans];
  }

  estimateAt(tH: number): CalibEstimate {
    const { fit, gp } = this.snapshotAt(tH);
    const eta = fit.eta;
    const np = eta.length;
    const e2Drug = this.dm.drugE2At(tH, eta);
    const yhat = Math.log(Math.max(e2Drug, MIPD_EPS));

    // デルタ法による予測対数分散 (パラメータ分)
    const grad = new Array<number>(np).fill(0);
    for (let p = 0; p < np; p++) {
      const etaP = eta.slice();
      etaP[p] += MIPD_JAC_STEP;
      grad[p] = (logPred(this.dm, tH, etaP) - yhat) / MIPD_JAC_STEP;
    }
    let varLogParam = 0;
    for (let a = 0; a < np; a++) for (let b = 0; b < np; b++) varLogParam += grad[a] * fit.cov[a][b] * grad[b];
    if (!Number.isFinite(varLogParam) || varLogParam < 0) varLogParam = 0;

    const g = this.gpConfig ? gp.predict(tH) : { mean: 0, var: 0 };
    const varLogResid = fit.prior.sigmaLog * fit.prior.sigmaLog;
    const sigmaTotal = Math.sqrt(Math.max(0, varLogParam + varLogResid + g.var));
    // 中心線 = GP 補正済み MAP 点予測 (事後モード)。不確かさは帯で表す (本家と同じ)
    return makeEstimate(
      [eta[0] ?? 0, eta[1] ?? 0, eta[2] ?? 0],
      e2Drug,
      Math.max(0, fit.baselinePGmL || 0),
      g.mean,
      g.mean,
      sigmaTotal
    );
  }

  summary(): CalibrationSummary {
    const f = this.final.fit;
    return {
      model: 'hybrid-mipd',
      scales: [Math.exp(f.eta[0]), Math.exp(f.eta[1]), Math.exp(f.eta[2])],
      informationGain: f.informationGain,
      priorDominated: f.priorDominated,
      nPostDose: f.nPostDose,
      converged: f.converged,
      gpActive: this.final.gp.active,
      baseline: f.baselinePGmL,
    };
  }
}
