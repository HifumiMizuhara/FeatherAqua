/**
 * 採血結果(実測E2濃度)によるPK曲線の校正。
 *
 * 参考: TransmtfTeam/Transmtf-HRT-Tracker の calibration.ts (OU-Kalman 方式)。
 * 同プロジェクト (MIT, Copyright (c) 2025 Transmtf Team) を基にした翻案。詳細は LICENSE 参照。
 * 対数比 x(t) = ln(実測 / モデル予測) を Ornstein–Uhlenbeck 過程と見なし、
 * 各採血値を観測としてカルマンフィルタ(+RTSスムーザ)で推定する。
 * 校正係数は exp(x(t)) で、E2 曲線に乗算される。
 *
 * - causal        : その時点までの採血情報のみを使う(前向きフィルタのみ)
 * - retrospective : 後の採血も過去の推定に反映する(RTSスムーザ)
 */

export type CalibrationMode = 'causal' | 'retrospective';

export interface LabResult {
  id: string;
  timeH: number;
  concValue: number;
  unit: 'pg/ml' | 'pmol/l';
}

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

export const OU_DEFAULT_PARAMS: OUCalibParams = {
  tau: 0.198,
  Theta: Math.LN2 / (7 * 24),
  sigma: 0.02,
  mu: 0.0,
};

const PMOL_PER_PG = 3.671;
const EPS = 0.1;
const MIN_FACTOR = 0.1;
const MAX_FACTOR = 10;

export function convertToPgMl(val: number, unit: 'pg/ml' | 'pmol/l'): number {
  return unit === 'pg/ml' ? val : val / PMOL_PER_PG;
}

export interface LabDiagnostic {
  id: string;
  timeH: number;
  observedPgMl: number;
  rawPredPgMl: number;
  /** 校正に使用されたか(予測がほぼ0・外れ値などは除外) */
  used: boolean;
}

interface Node {
  t: number;
  mPred: number;
  pPred: number;
  mFwd: number;
  pFwd: number;
  mSmooth: number;
}

export class OUCalibration {
  private nodes: Node[] = [];
  private params: OUCalibParams;
  private pInf: number;
  readonly mode: CalibrationMode;
  readonly diagnostics: LabDiagnostic[] = [];

  /**
   * @param rawConcAt 校正前のモデル予測 (pg/mL)
   */
  constructor(
    labs: LabResult[],
    rawConcAt: (timeH: number) => number,
    mode: CalibrationMode,
    params: OUCalibParams = OU_DEFAULT_PARAMS
  ) {
    this.mode = mode;
    this.params = params;
    const { tau, Theta, sigma, mu } = params;
    this.pInf = (sigma * sigma) / (2 * Theta);
    const tau2 = tau * tau;

    const obsList: { t: number; z: number }[] = [];
    for (const lab of labs) {
      const obs = convertToPgMl(Number(lab.concValue), lab.unit);
      const c0 = Number.isFinite(lab.timeH) ? rawConcAt(lab.timeH) : NaN;
      let used = false;
      if (Number.isFinite(obs) && obs > 0 && Number.isFinite(c0) && c0 >= EPS) {
        const z = Math.log(obs) - Math.log(c0);
        if (Number.isFinite(z) && Math.abs(z) <= 3.5) {
          obsList.push({ t: lab.timeH, z });
          used = true;
        }
      }
      this.diagnostics.push({
        id: lab.id,
        timeH: lab.timeH,
        observedPgMl: obs,
        rawPredPgMl: c0,
        used,
      });
    }
    obsList.sort((a, b) => a.t - b.t);

    // 前向きフィルタ
    let m = mu;
    let p = this.pInf;
    let prevT = 0;
    obsList.forEach((o, i) => {
      if (i > 0) {
        const dt = o.t - prevT;
        const phi = Math.exp(-Theta * dt);
        m = mu + phi * (m - mu);
        p = phi * phi * p + this.pInf * (1 - phi * phi);
      }
      const mPred = m;
      const pPred = p;
      const k = p / (p + tau2);
      m = m + k * (o.z - m);
      p = (1 - k) * p;
      this.nodes.push({ t: o.t, mPred, pPred, mFwd: m, pFwd: Math.max(p, 1e-12), mSmooth: m });
      prevT = o.t;
    });

    // RTS 後ろ向きスムーザ
    if (mode === 'retrospective') {
      for (let i = this.nodes.length - 2; i >= 0; i--) {
        const cur = this.nodes[i];
        const next = this.nodes[i + 1];
        const phi = Math.exp(-Theta * (next.t - cur.t));
        const gain = next.pPred > 1e-12 ? (cur.pFwd * phi) / next.pPred : 0;
        cur.mSmooth = cur.mFwd + gain * (next.mSmooth - next.mPred);
      }
    }
  }

  get activeCount(): number {
    return this.nodes.length;
  }

  /** 時刻 tH における対数比 x(t) の推定値 */
  logRatioAt(tH: number): number {
    const { Theta, mu } = this.params;
    const nodes = this.nodes;
    if (nodes.length === 0) return 0;

    // t 以前で最後の観測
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
    }

    // 因果モード: 最初の観測より前は校正なし(係数1)
    if (this.mode === 'causal') return k < 0 ? 0 : mF;

    const next = nodes[k + 1];
    if (!next) return mF;
    const phiN = Math.exp(-Theta * (next.t - tH));
    const pPredN = phiN * phiN * pF + this.pInf * (1 - phiN * phiN);
    const mPredN = mu + phiN * (mF - mu);
    const gain = pPredN > 1e-12 ? (pF * phiN) / pPredN : 0;
    return mF + gain * (next.mSmooth - mPredN);
  }

  factorAt(tH: number): number {
    const f = Math.exp(this.logRatioAt(tH));
    return Math.max(MIN_FACTOR, Math.min(MAX_FACTOR, f));
  }
}
