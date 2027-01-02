import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePackage } from '../src/data/parsePackage';
import { mergePackages } from '../src/data/mergePackage';
import { useRecords, emptyPackage } from '../src/data/records';
import { PkSimulator } from '../src/pk/pk_model';
import { createSimulator } from '../src/pk/factory';
import { windowStats } from '../src/pk/windowStats';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE_DATA = JSON.parse(fs.readFileSync(path.join(rootDir, 'example.json'), 'utf-8'));

const parse = (obj: unknown) => parsePackage(JSON.stringify(obj));
const sample = parse(EXAMPLE_DATA);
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
assert.throws(() => parse({ events: [], schemaVersion: 3 }), /schemaVersion/);
const oldGel = { id: 'gel', name: 'Test', concentrationMGmL: 3, defaultAreaCM2: 400, kPenBase: 0.14 };
const upgraded = parse({ events: [], schemaVersion: 1, gelProducts: [oldGel] });
assert.equal(upgraded.schemaVersion, 2);
assert.deepEqual(upgraded.gelProducts, [
  { id: 'gel', name: 'Test', mgPerUnit: 3, unitLabel: 'mL', defaultAreaCm2: 400, kPenBase: 0.14 },
]);
assert.deepEqual(parse(upgraded), upgraded);
assert.throws(() => parse({ events: [], gelProducts: [{ ...oldGel, unitLabel: 'pump' }] }), /mgPerUnit/);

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
records.syncFromStorage(JSON.stringify(sample));
assert.equal(writes, 0);
assert.deepEqual(records.current.value, sample);
assert.equal(records.syncNotice.value, 'synced');
records.syncFromStorage(JSON.stringify(actual));
assert.equal(writes, 0);
assert.deepEqual(records.current.value, actual);
blocked = true;
records.current.value = sample;
assert.equal(records.status.value, 'unsaved');
assert.deepEqual(JSON.parse(stored), actual);
records.syncFromStorage(JSON.stringify(emptyPackage()));
assert.equal(records.syncNotice.value, 'conflict');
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
blocked = true;
assert.equal(useRecords(storage).status.value, 'unsaved');
assert.equal(stored, legacy);
blocked = false;
const migrated = useRecords(storage);
assert.deepEqual(migrated.current.value, recovered);
const afterMigration = writes;
useRecords(storage);
assert.equal(writes, afterMigration);
assert.deepEqual(JSON.parse(stored), recovered);
assert.equal(migrated.repairs.value.length, 0);
assert.equal(useRecords(() => { throw Error('denied'); }).status.value, 'loadFailed');

// Excluded lab results, biomarkers, patch plannedWearHours, routines, gelProducts, symptomLogs & mergePackages
const excludedLab = { ...lab, excluded: true };
const withExcluded = parse({ events: [dose], labResults: [excludedLab] });
assert.equal(withExcluded.labResults?.[0].excluded, true);
assert.throws(() => parse({ events: [dose], labResults: [{ ...lab, excluded: 'yes' }] }), /excluded/);
const calSim = createSimulator([dose], [excludedLab], { enabled: true, model: 'ekf', mode: 'causal' });
assert.equal(calSim.getCalibration(), null);

const extendedPkg = parse({
  events: [{
    id: 'p1', route: 'patchApply', ester: 'E2', timeH: 200, doseMG: 0, weightKG: 60,
    extras: { releaseRateUGPerDay: 50, plannedWearHours: 48, note: 'left abdomen' },
  }],
  labResults: [{
    id: 'lx', timeH: 250, concValue: 180, unit: 'pg/ml', assay: 'lcms', note: 'trough',
    biomarkers: { t: 22, tUnit: 'ng/dl', lh: 0.4, fsh: 0.2, shbg: 60 },
  }],
  gelProducts: [{ id: 'g1', name: 'MyGel', mgPerUnit: 0.75, unitLabel: 'pump', defaultSite: 0, defaultAreaCm2: 750 }],
  symptomLogs: [{ id: 's1', timeH: 251, mood: 4, tags: ['calm'], note: 'good' }],
  settings: {
    routines: [{
      id: 'r1', label: 'Morning SL', intervalHours: 12, startTimeH: 200, enabled: true,
      entries: [{ route: 'sublingual', ester: 'EV', doseMG: 1, extras: { sublingualTier: 2 } }],
    }],
  },
});
assert.equal(extendedPkg.events[0].extras?.plannedWearHours, 48);
assert.equal(extendedPkg.events[0].extras?.note, 'left abdomen');
assert.equal(extendedPkg.labResults?.[0].assay, 'lcms');
assert.equal(extendedPkg.labResults?.[0].biomarkers?.t, 22);
assert.equal(extendedPkg.gelProducts?.length, 1);
assert.equal(extendedPkg.symptomLogs?.length, 1);
assert.equal(extendedPkg.settings?.routines?.length, 1);
assert.throws(() => parse({
  events: [{ id: 'pbad', route: 'patchApply', ester: 'E2', timeH: 200, doseMG: 0, weightKG: 60, extras: { releaseRateUGPerDay: 50, plannedWearHours: 0 } }],
}), /plannedWearHours/);

const merged = mergePackages(
  { ...extendedPkg },
  {
    ...extendedPkg,
    events: [
      extendedPkg.events[0], // duplicate id
      { ...dose, id: 'new_dose', timeH: 300 },
    ],
    labResults: [
      extendedPkg.labResults![0], // duplicate id
      { ...lab, id: 'new_lab', timeH: 310 },
    ],
  }
);
assert.equal(merged.stats.eventsAdded, 1);
assert.equal(merged.stats.eventsSkipped, 1);
assert.equal(merged.stats.labsAdded, 1);
assert.equal(merged.stats.labsSkipped, 1);
assert.equal(merged.merged.events.length, 2);
assert.equal(merged.merged.labResults?.length, 2);

const sim = new PkSimulator([dose]);
// A calibration step at a lab result is not a rate of change
const stepEvents = [{ id: 'step', route: 'oral', ester: 'EV', timeH: 100, doseMG: 2, weightKG: 60, extras: {} }];
const stepLabs = [{ id: 'a', timeH: 110, concValue: 400, unit: 'pg/ml' as const }];
const plainSim = createSimulator(stepEvents as any);
const stepSim = createSimulator(stepEvents as any, stepLabs);
assert.ok(Math.abs(stepSim.concentrationAt(110) - stepSim.concentrationAt(110 - 1e-6)) > 5);
const limit = Math.max(...[windowStats(plainSim, [], 90, 124)!].flatMap((x) => [x.dcdtMax, -x.dcdtMin]));
for (const h of [110 - 1e-5, 110 - 0.003, 110, 110.003]) assert.ok(Math.abs(stepSim.dCdtAt(h)) < limit * 20, `rate at ${h}`);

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
console.log('Import, storage, cross-tab sync, excluded labs and window statistics verified.');
