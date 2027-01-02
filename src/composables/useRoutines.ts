import type { DoseEvent, Routine } from '../types';
import { signature } from '../data/doseEntry';
import { normalizeRoute } from '../pk/pk_model';

export interface NextDueInfo {
  routine: Routine;
  dueTimeH: number;
  diffHours: number; // positive = in future, negative = overdue
  isOverdue: boolean;
  followingTimeH: number; // the occurrence after dueTimeH
}

const drugKey = (e: { route: string; ester: string }) => `${normalizeRoute(e.route)}:${e.ester}`;
const intervalOf = (r: Routine) => Math.max(1, Number(r.intervalHours) || 24);
const isEnabled = (r: Routine) => r.enabled && r.entries.length > 0 && r.intervalHours > 0;

/** Distance from `timeH` to the routine's nearest occurrence, as a fraction of its interval. */
function slotDistance(r: Routine, timeH: number) {
  const x = (timeH - r.startTimeH) / intervalOf(r);
  return Math.abs(x - Math.max(0, Math.round(x)));
}

/** Changed amounts still count, but an exact match wins when several routines use the same drug. */
function ownsEvent(routine: Routine, ev: DoseEvent, routines: Routine[]) {
  const key = drugKey(ev);
  const sig = signature(ev);
  let owner: Routine | null = null;
  let best = Infinity;
  for (const r of routines) {
    if (!r.entries.some((e) => drugKey(e) === key)) continue;
    const score = slotDistance(r, ev.timeH) + (r.entries.some((e) => signature(e) === sig) ? 0 : 0.25);
    if (score < best) {
      best = score;
      owner = r;
    }
  }
  return owner?.id === routine.id;
}

/**
 * Return the occurrence that needs attention: the latest one that has passed without being logged
 * or skipped, otherwise the next upcoming one. Older missed occurrences are not listed.
 * Doses logged from the routine card name their occurrence; other doses are assigned by time.
 */
export function computeNextDue(
  routine: Routine,
  events: DoseEvent[],
  nowH: number,
  routines: Routine[] = [routine]
): NextDueInfo {
  const interval = intervalOf(routine);
  const start = Number.isFinite(routine.startTimeH) ? routine.startTimeH : nowH;
  const slotTime = (n: number) => start + n * interval;
  const latest = Math.floor((nowH - start) / interval + 1e-9);

  const handled = new Set<number>();
  const unlinked: DoseEvent[] = [];
  for (const ev of events) {
    const { routineId, routineSlotH } = ev.extras ?? {};
    if (typeof routineId === 'string' && Number.isFinite(routineSlotH)) {
      if (routineId === routine.id) handled.add(Math.round((Number(routineSlotH) - start) / interval));
    } else if (ev.timeH >= nowH - interval * 4 && ev.timeH <= nowH + interval * 0.5 && ownsEvent(routine, ev, routines)) {
      unlinked.push(ev);
    }
  }

  const usedByDrug = new Map<string, Set<number>>();
  for (const ev of unlinked.sort((a, b) => a.timeH - b.timeH)) {
    const key = drugKey(ev);
    const used = usedByDrug.get(key) ?? new Set<number>();
    usedByDrug.set(key, used);
    const x = (ev.timeH - start) / interval;
    const before = Math.floor(x + 1e-9);
    const late = x - before;
    let slot: number | null = null;
    if (before >= 0 && late <= 0.45) slot = before;
    else if (late >= 0.75) slot = before + 1;
    // Between two occurrences: a late dose if the earlier one is still open, otherwise an early one.
    else if (before >= 0 && !used.has(before) && !handled.has(before)) slot = before;
    else if (late >= 0.55) slot = before + 1;
    if (slot !== null) used.add(slot);
  }
  for (const used of usedByDrug.values()) for (const n of used) handled.add(n);

  const skippedH = Number.isFinite(routine.skippedThroughH) ? routine.skippedThroughH! : -Infinity;
  let n = Math.max(0, latest);
  while (handled.has(n) || slotTime(n) <= skippedH + 1e-6) n++;

  const dueTimeH = slotTime(n);
  const diffHours = dueTimeH - nowH;
  return { routine, dueTimeH, diffHours, isOverdue: diffHours < -0.05, followingTimeH: dueTimeH + interval };
}

export function getActiveRoutinesStatus(routines: Routine[], events: DoseEvent[], nowH: number): NextDueInfo[] {
  const enabled = routines.filter(isEnabled);
  return enabled
    .map((r) => computeNextDue(r, events, nowH, enabled))
    .sort((a, b) => a.dueTimeH - b.dueTimeH);
}
