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
 * Occurrences for which every drug of the routine has a record.
 * Doses logged from the routine card name their occurrence; other doses are assigned by time.
 */
function handledSlots(
  routine: Routine,
  events: DoseEvent[],
  startH: number,
  fromH: number,
  toH: number,
  routines: Routine[]
): (slot: number) => boolean {
  const interval = intervalOf(routine);
  const byDrug = new Map(routine.entries.map((e) => [drugKey(e), new Set<number>()]));
  const unlinked: DoseEvent[] = [];
  for (const ev of events) {
    const { routineId, routineSlotH } = ev.extras ?? {};
    if (typeof routineId === 'string' && Number.isFinite(routineSlotH)) {
      if (routineId !== routine.id) continue;
      const x = (Number(routineSlotH) - startH) / interval;
      // Far from any occurrence: the schedule was moved after this dose was logged.
      if (Math.abs(x - Math.round(x)) > 0.25) continue;
      // A drug no longer in the routine means it was edited since; the occurrence is still done.
      const own = byDrug.get(drugKey(ev));
      for (const set of own ? [own] : byDrug.values()) set.add(Math.round(x));
    } else if (ev.timeH >= fromH && ev.timeH <= toH && ownsEvent(routine, ev, routines)) {
      unlinked.push(ev);
    }
  }

  for (const ev of unlinked.sort((a, b) => a.timeH - b.timeH)) {
    const used = byDrug.get(drugKey(ev))!;
    const x = (ev.timeH - startH) / interval;
    const before = Math.floor(x + 1e-9);
    const late = x - before;
    if (before >= 0 && late <= 0.45) used.add(before);
    else if (late >= 0.75) used.add(before + 1);
    // Between two occurrences: a late dose if the earlier one is still open, otherwise an early one.
    else if (before >= 0 && !used.has(before)) used.add(before);
    else if (late >= 0.55) used.add(before + 1);
  }
  return (slot) => [...byDrug.values()].every((set) => set.has(slot));
}

/**
 * Return the occurrence that needs attention: the latest one that has passed without being logged
 * or skipped, otherwise the next upcoming one. Older missed occurrences are not listed.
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
  const handled = handledSlots(routine, events, start, nowH - interval * 4, nowH + interval * 0.5, routines);
  const skippedH = Number.isFinite(routine.skippedThroughH) ? routine.skippedThroughH! : -Infinity;
  let n = Math.max(0, Math.floor((nowH - start) / interval + 1e-9));
  while (handled(n) || slotTime(n) <= skippedH + 1e-6) n++;

  const dueTimeH = slotTime(n);
  const diffHours = dueTimeH - nowH;
  return { routine, dueTimeH, diffHours, isOverdue: diffHours < -0.05, followingTimeH: dueTimeH + interval };
}

/** Upcoming occurrences up to `untilH` that have no record or planned dose yet. */
export function upcomingSlots(routines: Routine[], events: DoseEvent[], nowH: number, untilH: number) {
  const enabled = routines.filter((r) => isEnabled(r) && Number.isFinite(r.startTimeH));
  return enabled.flatMap((routine) => {
    const interval = intervalOf(routine);
    const start = routine.startTimeH;
    const handled = handledSlots(routine, events, start, nowH - interval * 4, untilH + interval * 0.5, enabled);
    const slots: { routineId: string; timeH: number }[] = [];
    for (let n = Math.max(0, Math.floor((nowH - start) / interval) + 1); start + n * interval <= untilH; n++) {
      const timeH = start + n * interval;
      if (!handled(n) && timeH > (routine.skippedThroughH ?? -Infinity) + 1e-6) slots.push({ routineId: routine.id, timeH });
    }
    return slots;
  });
}

export function getActiveRoutinesStatus(routines: Routine[], events: DoseEvent[], nowH: number): NextDueInfo[] {
  const enabled = routines.filter(isEnabled);
  return enabled
    .map((r) => computeNextDue(r, events, nowH, enabled))
    .sort((a, b) => a.dueTimeH - b.dueTimeH);
}
