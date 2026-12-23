import type { DoseEvent, Routine } from '../types';
import { signature } from '../data/doseEntry';

export interface NextDueInfo {
  routine: Routine;
  dueTimeH: number;
  diffHours: number; // positive = in future, negative = overdue
  isOverdue: boolean;
}

/**
 * Compute the next occurrence for a routine starting at `startTimeH` every `intervalHours`.
 * Looks at the latest matching logged event (within half an interval) so taking a dose early/late
 * cleanly advances the reminder without double-prompting.
 */
export function computeNextDue(routine: Routine, events: DoseEvent[], nowH: number): NextDueInfo {
  const interval = Math.max(1, Number(routine.intervalHours) || 24);
  const start = Number.isFinite(routine.startTimeH) ? routine.startTimeH : nowH;
  const sigs = new Set(routine.entries.map((e) => signature(e)));

  let lastMatchingH = -Infinity;
  for (const ev of events) {
    if (ev.timeH <= nowH + interval * 0.5 && sigs.has(signature(ev))) {
      if (ev.timeH > lastMatchingH) lastMatchingH = ev.timeH;
    }
  }

  // Find the first scheduled slot >= nowH - 0.5 * interval (or strictly after last matching event + half interval)
  let n = Math.floor((nowH - start) / interval);
  let candidate = start + n * interval;
  while (candidate < nowH - interval * 0.5) {
    candidate += interval;
  }
  while (Number.isFinite(lastMatchingH) && Math.abs(candidate - lastMatchingH) <= interval * 0.45) {
    candidate += interval;
  }

  const diffHours = candidate - nowH;
  return {
    routine,
    dueTimeH: candidate,
    diffHours,
    isOverdue: diffHours < -0.05,
  };
}

export function getActiveRoutinesStatus(routines: Routine[], events: DoseEvent[], nowH: number): NextDueInfo[] {
  return routines
    .filter((r) => r.enabled && r.entries.length > 0 && r.intervalHours > 0)
    .map((r) => computeNextDue(r, events, nowH))
    .sort((a, b) => a.dueTimeH - b.dueTimeH);
}
