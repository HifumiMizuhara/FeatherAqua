import type { DoseEvent } from '../types';

export function forecastExtrema(events: DoseEvent[], nowH: number, endH: number,
  concentrationAt: (h: number) => number, sampledPeak: number) {
  const doses = [...new Set(events
    .filter(e => e.ester !== 'CPA' && e.route !== 'patchRemove' && e.timeH <= endH)
    .map(e => e.timeH))].sort((a, b) => a - b);
  let peak = sampledPeak;
  let trough: number | null = null;
  for (const [i, h] of doses.entries()) {
    // Only a subsequent dose closes a cycle. Never use the forecast endpoint.
    if (i > 0 && h > nowH) {
      const before = Math.max(nowH, doses[i - 1], h - 1 / 3600);
      const value = concentrationAt(before);
      trough = Math.min(trough ?? value, value);
      peak = Math.max(peak, value);
    }
    // Refine rapid peaks even when the forecast grid is coarse.
    if (h + 2 < nowH) continue;
    const stop = Math.min(endH, doses[i + 1] ?? endH, h + 2);
    for (let m = 0; m <= 120; m += 5) {
      const time = h + m / 60;
      if (time > stop) break;
      if (time >= nowH) peak = Math.max(peak, concentrationAt(time));
    }
  }
  return { peak, trough };
}
