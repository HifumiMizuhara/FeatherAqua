import assert from 'node:assert/strict';
import { activePatches, duplicateExists, makeEvent, presets, recentEntries, template } from '../src/data/doseEntry';
import { parsePackage } from '../src/data/parsePackage';
import { getPatchInstanceId } from '../src/pk/pk_model';
import { forecastExtrema } from '../src/pk/forecastExtrema';

const [sl, half, , cpa, patch, remove, gel] = presets;
const first = makeEvent(sl, 100, 60);
const second = makeEvent(cpa, 100, 60);
const repeated = makeEvent(sl, 100 + 10 / 3600, 60);
const different = makeEvent(half, 100, 60);
const tomorrow = makeEvent(gel, 124, 60);
const decay = (h: number) => 200 - h;
const next = makeEvent(sl, 112, 60);
const nonDoses = [makeEvent(cpa, 130, 60), makeEvent(remove, 140, 60)];
const plan = [tomorrow, first, next, ...nonDoses];
for (const end of [124, 148, 200]) {
  assert.equal(forecastExtrema(plan, 100, end, decay, 100).trough, decay(124 - 1 / 3600));
}
assert.equal(forecastExtrema(plan, 101, 120, decay, 99).trough, decay(112 - 1 / 3600));
assert.equal(forecastExtrema([first, ...nonDoses], 100, 148, decay, 100).trough, null);
assert.equal(forecastExtrema([next, next], 100, 148, decay, 100).trough, null);
assert.equal(forecastExtrema([first], 100, 148, h => h === 100 + 5 / 60 ? 300 : 0, 100).peak, 300);
assert.deepEqual(recentEntries([first, second, tomorrow, repeated], 101), [sl, cpa]);
assert.ok(duplicateExists([first], [repeated]));
assert.ok(duplicateExists([], [first, repeated]));
assert.ok(!duplicateExists([first], [different, second]));
assert.ok(!duplicateExists([first], [makeEvent(sl, 100 + 1 / 60, 60)]));
assert.ok(!duplicateExists([first], [makeEvent(sl, 100, 60, first)]));
assert.equal(makeEvent(half, 101, 61, first).id, first.id);

const a = makeEvent(patch, 100, 60);
const b = makeEvent(template(a), 120, 60);
const off = makeEvent({ ...remove, extras: { patchRemovalFor: a.id } }, 120, 60);
const events = [b, off, a];
assert.notEqual(getPatchInstanceId(a), getPatchInstanceId(b));
assert.deepEqual(activePatches(events, 99), []);
assert.deepEqual(activePatches(events, 110), [a]);
assert.deepEqual(activePatches(events, 120), [b]);
assert.deepEqual(activePatches(events, 120, off.id), [b, a]);
assert.equal(makeEvent(template(a), 101, 60, a).extras?.patchInstanceId, a.id);
assert.deepEqual(template(off), remove);

const doseFavorites = [[sl, cpa], [template(off), template(a)], [gel]];
const backup = JSON.stringify({ events, settings: { doseFavorites } });
const restored = parsePackage(backup);
assert.deepEqual(restored.settings?.doseFavorites, doseFavorites);
assert.deepEqual(restored.events, events);
assert.throws(() => parsePackage(JSON.stringify({ events, settings: { doseFavorites: [[]] } })));
assert.throws(() => parsePackage(JSON.stringify({ events, settings: { doseFavorites: [[{ ...sl, doseMG: -1 }]] } })));
console.log('Dose entry, templates, duplicates and patch history verified.');
