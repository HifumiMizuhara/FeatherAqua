import type { PkSimulator } from './pk_model';
import type { LabResult } from '../types';

// Sample the same history independently of the chart's rendering resolution.
// A fixed clock grid keeps interior points stable when the window slides.
export function windowStats(sim: PkSimulator, labs: LabResult[], startH: number, nowH: number) {
  const events = sim.events;
  if (!events.length) return null;
  const last = events[events.length - 1].timeH;
  const start = Math.max(startH, events[0].timeH);
  const end = nowH - last >= 24 * 120 ? last : nowH;
  if (start > end) return null;

  const times = new Set([start, end]);
  // Limit background sampling on very long histories. Always refine near events.
  const step = Math.max(0.5, Math.ceil((end - start) / 24000) / 2);
  for (let i = Math.ceil(start / step); i * step < end; i++) times.add(i * step);
  function include(h: number) {
    if (start <= h && h <= end) times.add(h);
  }
  for (const { timeH } of events) {
    if (timeH + 2 < start || timeH > end) continue;
    include(timeH + 0.005);
    for (let minutes = 0; minutes <= 120; minutes += 5) include(timeH + minutes / 60);
  }
  for (const { timeH } of labs) {
    // Causal calibration can change abruptly at a measurement.
    include(timeH - 1 / 3600);
    include(timeH);
  }

  let e2Min = Infinity, e2Max = -Infinity, cpaMin = Infinity, cpaMax = -Infinity;
  let dcdtMin = Infinity, dcdtMax = -Infinity;
  let e2Area = 0, cpaArea = 0;
  let prevH = start, prevE2 = 0, prevCpa = 0;
  for (const h of [...times].sort((a, b) => a - b)) {
    const e2 = sim.concentrationAt(h);
    const cpa = sim.cpaConcentrationAt(h);
    const rate = sim.dCdtAt(h);
    e2Min = Math.min(e2Min, e2);
    e2Max = Math.max(e2Max, e2);
    cpaMin = Math.min(cpaMin, cpa);
    cpaMax = Math.max(cpaMax, cpa);
    dcdtMin = Math.min(dcdtMin, rate);
    dcdtMax = Math.max(dcdtMax, rate);
    e2Area += (prevE2 + e2) * (h - prevH) / 2;
    cpaArea += (prevCpa + cpa) * (h - prevH) / 2;
    prevH = h;
    prevE2 = e2;
    prevCpa = cpa;
  }
  const duration = end - start;
  return {
    e2Avg: duration ? e2Area / duration : prevE2,
    cpaAvg: duration ? cpaArea / duration : prevCpa,
    e2Min, e2Max, cpaMin, cpaMax, dcdtMin, dcdtMax,
  };
}
