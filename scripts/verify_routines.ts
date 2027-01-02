import assert from 'node:assert/strict';
import { computeNextDue, getActiveRoutinesStatus, upcomingSlots } from '../src/composables/useRoutines';
import { makeEvent, presets } from '../src/data/doseEntry';
import { scheduleIcs } from '../src/data/exporters';
import { parsePackage } from '../src/data/parsePackage';
import type { Entry } from '../src/data/doseEntry';
import type { DoseEvent, Routine } from '../src/types';

const [ev1, evHalf, , cpa] = presets;
const routine = (over: Partial<Routine> = {}): Routine =>
  ({ id: 'r', label: '', entries: [ev1], intervalHours: 12, startTimeH: 1000, enabled: true, ...over });
const taken = (timeH: number, e: Entry = ev1): DoseEvent => makeEvent(e, timeH, 60);
const linked = (timeH: number, slot: number, e: Entry = ev1, routineId = 'r'): DoseEvent =>
  makeEvent({ ...e, extras: { ...e.extras, routineId, routineSlotH: slot } }, timeH, 60);
const due = (r: Routine, events: DoseEvent[], now: number) => computeNextDue(r, events, now).dueTimeH;

// Never due before the first occurrence
const future = computeNextDue(routine({ intervalHours: 24 }), [], 986);
assert.equal(future.dueTimeH, 1000);
assert.equal(future.isOverdue, false);

// A missed dose stays until the next occurrence arrives; only the latest is shown
for (const now of [1005, 1007, 1011.9]) assert.equal(due(routine(), [], now), 1000);
assert.equal(computeNextDue(routine(), [], 1007).isOverdue, true);
assert.equal(due(routine(), [], 1012), 1012);
assert.equal(due(routine(), [], 1100), 1096);

// On time, early and late doses each cover exactly one occurrence
assert.equal(due(routine(), [taken(1001)], 1002), 1012);
assert.equal(due(routine(), [taken(998)], 999), 1012);
assert.equal(due(routine(), [taken(1007)], 1007), 1012);
assert.equal(due(routine(), [taken(1007)], 1013), 1012);
assert.equal(due(routine(), [taken(1000), taken(1007)], 1008), 1024);
assert.equal(due(routine(), [taken(1010.5)], 1010.6), 1000);

// Logging from the card resolves the named occurrence, however late
assert.equal(due(routine(), [linked(1011, 1000)], 1011), 1012);
assert.equal(due(routine(), [linked(1011, 1000)], 1013), 1012);
assert.equal(due(routine(), [linked(1012, 1012)], 1001), 1000);

// Skipping, and its persistence
assert.equal(due(routine({ skippedThroughH: 1000 }), [], 1007), 1012);
assert.equal(due(routine({ skippedThroughH: 1000 }), [], 1013), 1012);
const saved = parsePackage(JSON.stringify({ events: [linked(1011, 1000)], settings: { routines: [routine({ skippedThroughH: 1000 })] } }));
assert.equal(saved.settings?.routines[0].skippedThroughH, 1000);
assert.equal(saved.events[0].extras?.routineSlotH, 1000);
assert.throws(() => parsePackage(JSON.stringify({ events: [], settings: { routines: [{ ...routine(), skippedThroughH: 'x' }] } })), /skippedThroughH/);

// A changed amount still counts; another drug does not
assert.equal(due(routine(), [taken(1000, evHalf)], 1002), 1012);
assert.equal(due(routine(), [taken(1000, cpa)], 1002), 1000);

// Separate morning and evening routines do not claim each other's doses
for (const evening of [ev1, evHalf]) {
  const pair = [
    routine({ id: 'am', intervalHours: 24 }),
    routine({ id: 'pm', intervalHours: 24, startTimeH: 1012, entries: [evening] }),
  ];
  const status = (events: DoseEvent[], now: number) =>
    Object.fromEntries(getActiveRoutinesStatus(pair, events, now).map((i) => [i.routine.id, i.dueTimeH]));
  assert.deepEqual(status([taken(1000)], 1013), { am: 1024, pm: 1012 });
  assert.deepEqual(status([taken(1000), taken(1012, evening)], 1013), { am: 1024, pm: 1036 });
  assert.deepEqual(status([taken(1000, evHalf)], 1001), { am: 1024, pm: 1012 });
}

// A routine with several drugs is done once each has a record
const both = routine({ entries: [ev1, cpa] });
assert.equal(due(both, [taken(1000)], 1002), 1000);
assert.equal(due(both, [taken(1000), taken(1000.5, cpa)], 1002), 1012);
assert.equal(due(both, [linked(1003, 1000), linked(1003, 1000, cpa)], 1003), 1012);

// Editing: a replaced drug keeps its record, a moved schedule is not marked as done
assert.equal(due(routine({ entries: [cpa] }), [linked(1000, 1000)], 1002), 1012);
assert.equal(due(routine({ intervalHours: 24, startTimeH: 1012 }), [linked(1000, 1000)], 1002), 1012);

// Forecast slots exclude past, skipped, recorded and planned occurrences
const times = (r: Routine, events: DoseEvent[], until: number) => upcomingSlots([r], events, 1001, until).map((s) => s.timeH);
assert.deepEqual(times(routine(), [], 1036), [1012, 1024, 1036]);
assert.deepEqual(times(routine(), [taken(1024)], 1036), [1012, 1036]);
assert.deepEqual(times(routine({ skippedThroughH: 1012 }), [linked(1024, 1024)], 1036), [1036]);
assert.deepEqual(times(routine({ startTimeH: 1030 }), [], 1036), [1030]);
assert.deepEqual(times(routine({ enabled: false }), [], 1036), []);

const ics = scheduleIcs([routine()], [makeEvent(presets[4], 990, 60)], 1000);
assert.equal(ics.match(/BEGIN:VALARM/g)?.length, 2);
assert.equal(ics.match(/END:VALARM\r\nEND:VEVENT/g)?.length, 2);
console.log('Routine due times, skips and dose assignment verified.');
