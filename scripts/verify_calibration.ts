import { PkSimulator } from '../src/pk/pk_model';

const t0 = Date.UTC(2025, 0, 1) / 3600000;
const events = [0, 7, 14, 21].map((d, i) => ({
  id: `e${i}`, route: 'injection', ester: 'EV', timeH: t0 + d * 24, doseMG: 5, weightKG: 60,
}));
const sim = new PkSimulator(events as any);
const tLab = t0 + 24 * 24;
const raw = sim.rawConcentrationAt(tLab);
console.log('raw pred', raw.toFixed(1));
sim.setCalibration([{ id: 'l', timeH: tLab, concValue: raw * 2, unit: 'pg/ml' }], 'causal');
const cal = sim.concentrationAt(tLab);
console.assert(cal > raw * 1.3 && cal < raw * 2.01, 'shrunk toward 2x');
console.assert(Math.abs(sim.concentrationAt(t0 + 24) / sim.rawConcentrationAt(t0 + 24) - 1) < 1e-9, 'causal: before lab unchanged');
const far = sim.concentrationAt(tLab + 24 * 60) / sim.rawConcentrationAt(tLab + 24 * 60);
console.assert(far < 1.05, 'decays to 1');
sim.setCalibration([{ id: 'l', timeH: tLab, concValue: raw * 2 * 3.671, unit: 'pmol/l' }], 'retrospective');
console.assert(sim.concentrationAt(tLab - 24) / sim.rawConcentrationAt(tLab - 24) > 1.2, 'retro: past affected');
sim.setCalibration([], 'causal');
console.assert(sim.concentrationAt(tLab) === raw, 'cleared');
console.log('cal at lab', cal.toFixed(1), 'ok');
