/**
 * 拡張カルマンフィルタ (EKF) による個人化 E2 モデル。
 *
 * 参考: TransmtfTeam/Transmtf-HRT-Tracker の personalModel.ts (MIT, Copyright (c) 2025 Transmtf Team)。
 * θ = [θs (ln 振幅), θk (ln 消失速度スケール)] を、採血 1 件ごとに EKF で更新する。
 * 観測は y = ln(実測 − ベースライン)、観測モデルは ln f(θ) (f = 個別化 PK 曲線)。
 * NIS が χ²(1) の 95% 点を超える採血は外れ値として観測ノイズを 4 倍にする。
 *
 * ※ 本家の CPA 関連 (E2 から推定したアドヒアランスの CPA への適用、CPA による E2 クリアランス阻害) は
 *    このプロジェクトの CPA モデルと前提が異なるため移植していない。
 */

import {
  makeEstimate,
  normalizeLabs,
  type CalibEstimate,
  type CalibrationMode,
  type CalibrationSummary,
  type Calibrator,
  type DrugModel,
  type LabDiagnostic,
  type LabResult,
} from './calibration';

type Mat2 = [[number, number], [number, number]];

export interface EkfState {
  thetaMean: [number, number];
  thetaCov: Mat2;
  Q: Mat2;
  Rlog: number;
  /** 処理した採血の総数 (投与前 + 投与後) */
  observationCount: number;
  /** 投与後の採血数 (パラメータ学習に使われた数) */
  postDoseObservationCount: number;
  /** 投与前採血による内因性ベースライン (pg/mL) */
  baselinePGmL?: number;
}

export interface EkfDiagnostics {
  NIS: number;
  isOutlier: boolean;
  residualLog: number;
  predictedPGmL: number;
  observedPGmL: number;
  convergenceScore: number;
  thetaS: number;
  thetaK: number;
  isBaseline: boolean;
}

const EKF_INITIAL_COV: Mat2 = [[0.25, 0.0], [0.0, 0.09]];
const EKF_Q: Mat2 = [[0.0004, 0.0], [0.0, 0.0001]];
const EKF_RLOG = 0.04;
const EKF_EPS = 0.1;
const EKF_CHI2_95 = 3.841;
const EKF_DELTA_K = 0.01;
const EKF_SIGMA_RESIDUAL_LOG = 0.27;
const EKF_Q_REF_PERIOD_H = 30 * 24;

export function initEkfState(): EkfState {
  return {
    thetaMean: [0, 0],
    thetaCov: EKF_INITIAL_COV,
    Q: EKF_Q,
    Rlog: EKF_RLOG,
    observationCount: 0,
    postDoseObservationCount: 0,
  };
}

function convergenceOf(P: Mat2): number {
  const initialTrace = EKF_INITIAL_COV[0][0] + EKF_INITIAL_COV[1][1];
  return Math.max(0, Math.min(1, 1 - (P[0][0] + P[1][1]) / initialTrace));
}

function e2WithTheta(dm: DrugModel, tH: number, theta: [number, number]): number {
  return dm.drugE2At(tH, [theta[0], theta[1], 0]);
}

/** 採血 1 件を取り込んだ EKF 更新 */
export function ekfUpdate(
  dm: DrugModel,
  state: EkfState,
  lab: { timeH: number; obsPgMl: number },
  prevLabTimeH?: number
): { newState: EkfState; diagnostics: EkfDiagnostics } {
  const obsPGmL = lab.obsPgMl;
  const theta = state.thetaMean.slice() as [number, number];
  const dtH = prevLabTimeH !== undefined ? Math.max(24, lab.timeH - prevLabTimeH) : EKF_Q_REF_PERIOD_H;
  const qScale = dtH / EKF_Q_REF_PERIOD_H;
  const P: Mat2 = [
    [state.thetaCov[0][0] + state.Q[0][0] * qScale, state.thetaCov[0][1] + state.Q[0][1] * qScale],
    [state.thetaCov[1][0] + state.Q[1][0] * qScale, state.thetaCov[1][1] + state.Q[1][1] * qScale],
  ];

  const predPGmL = e2WithTheta(dm, lab.timeH, theta);
  const yhat = Math.log(Math.max(predPGmL, EKF_EPS));

  // 初回投与前: ベースラインの逐次平均に加えるだけ (PK 情報は持たない)
  if (!(dm.firstDoseH <= lab.timeH)) {
    const prevBaseline = state.baselinePGmL ?? 0;
    const prevCount = state.observationCount;
    const baselinePGmL = prevCount === 0 ? obsPGmL : (prevBaseline * prevCount + obsPGmL) / (prevCount + 1);
    return {
      newState: { ...state, baselinePGmL, observationCount: state.observationCount + 1 },
      diagnostics: {
        NIS: 0,
        isOutlier: false,
        residualLog: 0,
        predictedPGmL: predPGmL,
        observedPGmL: obsPGmL,
        convergenceScore: convergenceOf(state.thetaCov),
        thetaS: Math.exp(state.thetaMean[0]),
        thetaK: Math.exp(state.thetaMean[1]),
        isBaseline: true,
      },
    };
  }

  const predPerturbed = e2WithTheta(dm, lab.timeH, [theta[0], theta[1] + EKF_DELTA_K]);
  const yhatPerturbed = Math.log(Math.max(predPerturbed, EKF_EPS));
  const H: [number, number] = [1.0, (yhatPerturbed - yhat) / EKF_DELTA_K];

  // ベースラインを差し引いた薬剤由来分のみで学習 (二重計上を防ぐ)
  const baseline =
    state.baselinePGmL !== undefined && Number.isFinite(state.baselinePGmL) ? Math.max(0, state.baselinePGmL) : 0;
  const y = Math.log(Math.max(obsPGmL - baseline, EKF_EPS));

  const innovation = y - yhat;
  const HPH = H[0] * H[0] * P[0][0] + 2 * H[0] * H[1] * P[0][1] + H[1] * H[1] * P[1][1];
  const S = HPH + state.Rlog;
  const NIS = S > 0 ? (innovation * innovation) / S : 0;
  const isOutlier = NIS > EKF_CHI2_95;
  const Seff = HPH + (isOutlier ? state.Rlog * 4.0 : state.Rlog);

  const K: [number, number] = [
    (P[0][0] * H[0] + P[0][1] * H[1]) / Seff,
    (P[1][0] * H[0] + P[1][1] * H[1]) / Seff,
  ];
  const thetaNew: [number, number] = [theta[0] + K[0] * innovation, theta[1] + K[1] * innovation];

  const i00 = 1 - K[0] * H[0];
  const i01 = -K[0] * H[1];
  const i10 = -K[1] * H[0];
  const i11 = 1 - K[1] * H[1];
  const PNew: Mat2 = [
    [i00 * P[0][0] + i01 * P[1][0], i00 * P[0][1] + i01 * P[1][1]],
    [i10 * P[0][0] + i11 * P[1][0], i10 * P[0][1] + i11 * P[1][1]],
  ];
  PNew[0][1] = PNew[1][0] = (PNew[0][1] + PNew[1][0]) / 2;
  PNew[0][0] = Math.max(PNew[0][0], 1e-6);
  PNew[1][1] = Math.max(PNew[1][1], 1e-6);

  const newState: EkfState = {
    thetaMean: thetaNew,
    thetaCov: PNew,
    Q: state.Q,
    Rlog: state.Rlog,
    observationCount: state.observationCount + 1,
    postDoseObservationCount: state.postDoseObservationCount + 1,
    baselinePGmL: state.baselinePGmL,
  };

  return {
    newState,
    diagnostics: {
      NIS,
      isOutlier,
      residualLog: innovation,
      predictedPGmL: predPGmL,
      observedPGmL: obsPGmL,
      convergenceScore: convergenceOf(PNew),
      thetaS: Math.exp(thetaNew[0]),
      thetaK: Math.exp(thetaNew[1]),
      isBaseline: false,
    },
  };
}

interface Snapshot {
  timeH: number;
  state: EkfState;
}

export class EkfCalibrator implements Calibrator {
  readonly model = 'ekf' as const;
  readonly mode: CalibrationMode;
  readonly diagnostics: LabDiagnostic[] = [];
  readonly ekfDiagnostics: EkfDiagnostics[] = [];
  private timeline: Snapshot[];
  private finalState: EkfState;
  private dm: DrugModel;

  constructor(labs: LabResult[], dm: DrugModel, mode: CalibrationMode) {
    this.mode = mode;
    this.dm = dm;
    const sorted = normalizeLabs(labs).filter((l) => Number.isFinite(l.obsPgMl) && l.obsPgMl > 0);

    let state = initEkfState();
    this.timeline = [{ timeH: -Infinity, state }];
    for (let i = 0; i < sorted.length; i++) {
      const prev = i > 0 ? sorted[i - 1].timeH : undefined;
      const { newState, diagnostics } = ekfUpdate(dm, state, sorted[i], prev);
      state = newState;
      this.timeline.push({ timeH: sorted[i].timeH, state });
      this.ekfDiagnostics.push(diagnostics);
      this.diagnostics.push({
        id: sorted[i].id,
        timeH: sorted[i].timeH,
        observedPgMl: sorted[i].obsPgMl,
        rawPredPgMl: dm.drugE2At(sorted[i].timeH),
        role: diagnostics.isBaseline ? 'baseline' : diagnostics.isOutlier ? 'outlier' : 'fit',
        used: true,
      });
    }
    this.finalState = state;
  }

  get activeCount(): number {
    return this.finalState.postDoseObservationCount;
  }

  /** 因果モード: tH 以前で最新のスナップショット / 遡及モード: 最終状態 */
  stateAt(tH: number): EkfState {
    if (this.mode !== 'causal') return this.finalState;
    const tl = this.timeline;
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
    return tl[ans].state;
  }

  estimateAt(tH: number): CalibEstimate {
    const st = this.stateAt(tH);
    const theta = st.thetaMean;
    const P = st.thetaCov;
    const baseline =
      st.baselinePGmL !== undefined && Number.isFinite(st.baselinePGmL) ? Math.max(0, st.baselinePGmL) : 0;
    const e2Base = e2WithTheta(this.dm, tH, theta);
    const yhat = Math.log(Math.max(e2Base, EKF_EPS));
    const yhatPlus = Math.log(Math.max(e2WithTheta(this.dm, tH, [theta[0], theta[1] + EKF_DELTA_K]), EKF_EPS));
    const H1 = (yhatPlus - yhat) / EKF_DELTA_K;
    const raw = P[0][0] + 2 * H1 * P[0][1] + H1 * H1 * P[1][1];
    const sigma2Param = Number.isFinite(raw) && raw > 0 ? raw : 0;
    const sigmaTotal = Math.sqrt(sigma2Param + EKF_SIGMA_RESIDUAL_LOG * EKF_SIGMA_RESIDUAL_LOG);
    // e2Base は振幅 θs 込み。eta[0] は内訳計算用に記録する
    return makeEstimate([theta[0], theta[1], 0], e2Base, baseline, 0.5 * sigma2Param, 0, sigmaTotal);
  }

  summary(): CalibrationSummary {
    const st = this.finalState;
    return {
      model: 'ekf',
      thetaS: Math.exp(st.thetaMean[0]),
      thetaK: Math.exp(st.thetaMean[1]),
      convergence: convergenceOf(st.thetaCov),
      postDoseCount: st.postDoseObservationCount,
      baseline: st.baselinePGmL ?? 0,
    };
  }
}
