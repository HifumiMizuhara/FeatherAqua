/**
 * 校正モデル (EKF / OU-Kalman / Hybrid-MIPD) × モード (causal / retrospective) の動作確認。
 *   npx tsx scripts/verify_calibration.ts
 */
import { PkSimulator } from '../src/pk/pk_model';
import type { CalibrationMode, CalibrationModel } from '../src/pk/calibration';

let failed = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failed++;
    console.error('  NG:', msg);
  } else {
    console.log('  ok:', msg);
  }
}

const t0 = Date.UTC(2025, 0, 1) / 3600000;
const events = Array.from({ length: 12 }, (_, i) => ({
  id: `e${i}`, route: 'injection', ester: 'EV', timeH: t0 + i * 7 * 24, doseMG: 5, weightKG: 60,
}));
const base = new PkSimulator(events as any);
const tLab = t0 + 24 * 24;
const raw = base.rawConcentrationAt(tLab);
console.log('raw pred at lab', raw.toFixed(1));

// 母集団モデルが η = 0 で変わらないこと
check(base.drugConcentrationAt(tLab, [0, 0, 0]) === raw, 'η=0 は母集団曲線と一致');

const MODELS: CalibrationModel[] = ['ekf', 'ou-kalman', 'hybrid-mipd'];
const MODES: CalibrationMode[] = ['causal', 'retrospective'];

for (const model of MODELS) {
  for (const mode of MODES) {
    console.log(`[${model} / ${mode}]`);
    const sim = new PkSimulator(events as any);
    sim.setCalibration([{ id: 'l', timeH: tLab, concValue: raw * 2, unit: 'pg/ml' }], mode, model);
    const cal = sim.concentrationAt(tLab);
    check(cal > raw * 1.2 && cal < raw * 2.2, `実測 2 倍の方向へ縮小推定 (×${(cal / raw).toFixed(2)})`);
    const est = sim.calibrationAt(tLab)!;
    check(est.ci95[0] <= est.ci68[0] && est.ci68[0] <= est.center && est.center <= est.ci68[1] && est.ci68[1] <= est.ci95[1],
      `CI の順序 (${est.ci95[0].toFixed(0)} ≤ ${est.ci68[0].toFixed(0)} ≤ ${est.center.toFixed(0)} ≤ ${est.ci68[1].toFixed(0)} ≤ ${est.ci95[1].toFixed(0)})`);
    const before = sim.concentrationAt(t0 + 24) / sim.rawConcentrationAt(t0 + 24);
    // 因果モードの採血前は事前分布のまま。EKF は事前分散の Jensen 補正 exp(σ²/2)≈1.14、
    // OU は exp(P∞/2)≈1.025 だけ上振れする (本家と同じ)。MIPD は事前モードなので 1。
    const priorMax = model === 'ekf' ? 1.15 : 1.03;
    if (mode === 'causal') check(before < priorMax, `因果: 採血前は事前分布のまま (×${before.toFixed(3)})`);
    // OU は平均回帰の半減期 7 日なので、23 日前への遡及効果は小さい
    else check(before > (model === 'ou-kalman' ? 1.03 : 1.1), `遡及: 採血前にも反映 (×${before.toFixed(3)})`);
    const bd = sim.breakdownAt(tLab);
    check(Math.abs(bd.injection_pg_ml + bd.baseline_pg_ml - bd.total_pg_ml) < 1e-6, '内訳の合計 = 総量');

    // 投与前採血 → ベースライン
    const sim2 = new PkSimulator(events as any);
    sim2.setCalibration([
      { id: 'b', timeH: t0 - 48, concValue: 30, unit: 'pg/ml' },
      { id: 'l', timeH: tLab, concValue: raw + 30, unit: 'pg/ml' },
    ], mode, model);
    const d = sim2.getCalibration()!.diagnostics;
    check(d.find((x) => x.id === 'b')?.role === 'baseline', '投与前採血はベースライン扱い');
    const b = sim2.calibrationAt(tLab)!.baseline;
    check(Math.abs(b - 30) < 1e-9, `ベースライン = 30 (${b})`);
    const c2 = sim2.concentrationAt(tLab);
    check(Math.abs(c2 / (raw + 30) - 1) < 0.1, `ベースライン差し引き後はほぼ母集団どおり (${c2.toFixed(1)} vs ${(raw + 30).toFixed(1)})`);
  }
}

// 多数採血: MIPD が消失速度を同定できるか (真値: 消失 0.7 倍)
{
  console.log('[hybrid-mipd: 個別化]');
  const truth = new PkSimulator(events as any);
  const labs = [3, 5, 6, 8, 10, 11].map((w, i) => {
    const t = t0 + w * 7 * 24 + 96;
    return { id: `m${i}`, timeH: t, concValue: truth.drugConcentrationAt(t, [0, Math.log(0.7), 0]), unit: 'pg/ml' as const };
  });
  const sim = new PkSimulator(events as any);
  sim.setCalibration(labs, 'retrospective', 'hybrid-mipd');
  const s = sim.getCalibration()!.summary();
  if (s.model === 'hybrid-mipd') {
    console.log('  scales', s.scales.map((x) => x.toFixed(3)), 'gain', s.informationGain.map((x) => x.toFixed(2)), 'gp', s.gpActive);
    check(s.scales[1] < 0.95, `消失速度スケールが 1 未満へ (${s.scales[1].toFixed(3)})`);
  }
  const errs = labs.map((l) => Math.abs(sim.concentrationAt(l.timeH) / l.concValue - 1));
  check(Math.max(...errs) < 0.15, `採血点での相対誤差 < 15% (max ${(Math.max(...errs) * 100).toFixed(1)}%)`);

  sim.setCalibration(labs, 'retrospective', 'ekf');
  const e = sim.getCalibration()!.summary();
  if (e.model === 'ekf') {
    console.log('  ekf θs', e.thetaS.toFixed(3), 'θk', e.thetaK.toFixed(3), 'conv', e.convergence.toFixed(2));
    check(e.convergence > 0, 'EKF 収束度 > 0');
  }
}

{
  const sim = new PkSimulator(events as any);
  sim.setCalibration([{ id: 'b', timeH: t0 - 48, concValue: 30, unit: 'pg/ml' }], 'causal', 'ekf');
  check(sim.getCalibration() === null, '投与前採血のみなら個人化しない');
  sim.setCalibration([], 'causal', 'ekf');
  check(sim.concentrationAt(tLab) === raw, '採血なしで校正解除');
}

if (failed) {
  console.error(`${failed} 件失敗`);
  process.exit(1);
}
console.log('all ok');
