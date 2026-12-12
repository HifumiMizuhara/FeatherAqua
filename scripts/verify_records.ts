import assert from 'node:assert/strict';
import { DEFAULT_HRT_DATA } from '../src/data/defaultData';
import { parsePackage } from '../src/data/parsePackage';
import { useRecords, emptyPackage } from '../src/data/records';
import { PkSimulator } from '../src/pk/pk_model';
import { windowStats } from '../src/pk/windowStats';

const parse = (obj: unknown) => parsePackage(JSON.stringify(obj));
const sample = parse(DEFAULT_HRT_DATA);
assert.equal(sample.events.length, 90);
assert.deepEqual(parse(sample), sample);
const dose = { id: 'd1', timeH: 100.2, route: 'sublingual', ester: 'EV', doseMG: 1, weightKG: 60 };
const lab = { id: 'l1', timeH: 105, concValue: 123, unit: 'pg/ml' };
const actual = parse({ data: { events: [dose], labResults: [lab] }, note: 'preserve' });
assert.equal(actual.note, 'preserve');
assert.equal(actual.data, undefined);
assert.equal(actual.events[0].timeH, dose.timeH);
assert.deepEqual(actual.labResults, [lab]);
assert.equal(parse({ events: [{ ...dose, route: 'sl' }] }).events[0].route, 'sublingual');
for (const field of Object.keys(dose).filter(k => k !== 'id')) {
  assert.throws(() => parse({ events: [{ ...dose, [field]: undefined }] }), new RegExp(field));
}
for (const invalid of [{ weightKG: 0 }, { timeH: 'NaN' }, { timeH: 1e30 }, { doseMG: -1 },
  { route: 'unknown' }, { ester: 'CPA' }, { extras: { sublingualTier: 7 } }]) {
  assert.throws(() => parse({ events: [{ ...dose, ...invalid }] }));
}
assert.throws(() => parse({ events: [dose, dose], labResults: [lab, lab] }), /events\[1\].id\nlabResults\[1\].id/);
assert.throws(() => parse({ events: [], labResults: [{ ...lab, unit: 'other' }] }), /unit/);
assert.throws(() => parse({ events: [], labResults: {} }), /labResults/);
assert.throws(() => parse({ events: [], schemaVersion: 2 }), /schemaVersion/);

// Synthetic old exporter formats, independent of personal backups.
const legacy = JSON.stringify({
  schemaVersion: '1', format: 'Transmtf-HRT-Tracker',
  dose_events: [
    { route: 'patch_on', ester: 'ev', id: 8, time_h: 24, weightKg: 65,
      extras: { releaseRateUgPerDay: '25', patchInstanceId: 8, custom: 'keep' } },
    { route: 'patch_off', ester: 'EV', timestampMs: 48 * 3600000, weight_kg: 65,
      extras: { patchRemovalFor: 8 } },
  ],
  lab_results: [{ time_h: 50, conc_value: '75', unit: ' pg / mL ' }],
  settings: { calibration: { enabled: 'false', mode: 'Causal', model: 'OU_Kalman' } },
});
const changes: string[] = [];
const recovered = parsePackage('\uFEFF' + legacy, changes);
assert.ok(changes.includes('events[0].ester'));
assert.equal(recovered.events[0].legacyEster, 'ev');
assert.equal(recovered.events[0].extras?.custom, 'keep');
assert.equal(recovered.events[0].extras?.releaseRateUGPerDay, 25);
assert.equal(recovered.events[1].timeH, 48);
assert.equal(recovered.events[1].extras?.patchRemovalFor, '8');
assert.equal(recovered.events[1].doseMG, 0);
assert.ok(recovered.events.every(e => e.ester === 'E2' && e.id));
assert.equal(recovered.labResults?.[0].unit, 'pg/ml');
assert.equal(recovered.settings?.calibration.enabled, false);
const again: string[] = [];
assert.deepEqual(parsePackage(JSON.stringify(recovered), again), recovered);
assert.deepEqual(again, []);
assert.equal(parse([dose]).events.length, 1);
assert.throws(() => parse({ events: [{ ...dose, route: 'patchApply' }] }), /ester/);
assert.throws(() => parse({ events: [{ ...dose, route: 'gel' }] }), /ester/);
assert.throws(() => parse({ events: [{ ...dose, route: 'patchApply', ester: 'CPA', extras: { releaseRateUGPerDay: 25 } }] }), /ester/);
assert.throws(() => parse({ events: [dose, { ...dose, id: 'bad', weightKG: undefined }] }), /weightKG/);

let stored = JSON.stringify(actual);
let writes = 0;
let blocked = false;
const storage = () => ({
  getItem: () => stored,
  setItem: (_: string, value: string) => {
    if (blocked) throw Error('quota');
    writes++;
    stored = value;
  },
});
const records = useRecords(storage);
records.demo.value = sample;
records.current.value = emptyPackage();
assert.equal(writes, 0);
records.demo.value = null;
assert.deepEqual(records.current.value, actual);
blocked = true;
records.current.value = sample;
assert.equal(records.status.value, 'unsaved');
assert.deepEqual(JSON.parse(stored), actual);
blocked = false;
records.save();
assert.equal(records.status.value, 'saved');
assert.deepEqual(JSON.parse(stored), sample);
stored = 'broken';
const broken = useRecords(storage);
broken.current.value = actual;
assert.equal(broken.status.value, 'loadFailed');
assert.equal(broken.unreadable, stored);
assert.equal(stored, 'broken');
broken.importRecords(actual);
assert.equal(broken.status.value, 'saved');
assert.deepEqual(JSON.parse(stored), actual);
stored = legacy;
const migrated = useRecords(storage);
assert.equal(stored, legacy);
assert.deepEqual(migrated.current.value, recovered);
assert.ok(migrated.repairs.value.length);
migrated.current.value = { ...migrated.current.value };
assert.deepEqual(JSON.parse(stored), recovered);
assert.equal(migrated.repairs.value.length, 0);
assert.equal(useRecords(() => { throw Error('denied'); }).status.value, 'loadFailed');

const sim = new PkSimulator([dose]);
const stats = windowStats(sim, [], 90, 124)!;
assert.deepEqual(stats, windowStats(sim, [], 0, 124));
assert.equal(windowStats(sim, [], 0, 99), null);
const future = new PkSimulator([dose, { ...dose, id: 'd2', timeH: 125, doseMG: 50 }]);
assert.deepEqual(stats, windowStats(future, [], 90, 124));
const fine = sim.simulateGrid(dose.timeH, 124, 1 / 60);
const peak = Math.max(...fine.map(p => p.e2Total));
assert.ok(Math.abs(stats.e2Max / peak - 1) < 0.01);
const avg = fine.reduce((sum, p) => sum + p.e2Total, 0) / fine.length;
assert.ok(Math.abs(stats.e2Avg / avg - 1) < 0.01);
console.log('Import, storage, demo isolation and window statistics verified.');
