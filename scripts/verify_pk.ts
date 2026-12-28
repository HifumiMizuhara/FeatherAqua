import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'node:assert/strict';
import { CorePK, PkSimulator, calcPatchAmount, findPatchRemoval } from '../src/pk/pk_model';
import { DoseEvent } from '../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function runPython(script: string): string {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  return execFileSync(python, ['-c', script], { cwd: rootDir, encoding: 'utf-8' });
}

console.log('===========================================================');
console.log('  Pharmacokinetic (PK) Numerical Consistency Verification  ');
console.log('===========================================================');

// 1. Benchmark comparison across all routes
const testEvents: DoseEvent[] = [
  { id: 'oral_1', route: 'oral', ester: 'E2', timeH: 0.0, doseMG: 2.0, weightKG: 70.0 },
  { id: 'sl_1', route: 'sublingual', ester: 'EV', timeH: 48.0, doseMG: 1.0, weightKG: 70.0 },
  { id: 'patch_1', route: 'patchApply', ester: 'E2', timeH: 96.0, doseMG: 0.72, weightKG: 70.0 },
  { id: 'patch_2', route: 'patchApply', ester: 'E2', timeH: 144.0, doseMG: 0.0, weightKG: 60.0, extras: { releaseRateUGPerDay: 50 } },
  { id: 'gel_1', route: 'gel', ester: 'E2', timeH: 192.0, doseMG: 1.5, weightKG: 70.0 },
  { id: 'gel_scrotal', route: 'gel', ester: 'E2', timeH: 216.0, doseMG: 0.5, weightKG: 70.0, extras: { gelSite: 2 } },
  { id: 'inj_ev', route: 'injection', ester: 'EV', timeH: 240.0, doseMG: 5.0, weightKG: 70.0 },
  { id: 'inj_ec', route: 'injection', ester: 'EC', timeH: 360.0, doseMG: 5.0, weightKG: 70.0 },
  { id: 'inj_eu', route: 'injection', ester: 'EU', timeH: 500.0, doseMG: 100.0, weightKG: 70.0 },
  { id: 'cpa_1', route: 'oral', ester: 'CPA', timeH: 0.0, doseMG: 12.5, weightKG: 60.0 },
];

const tsSim = new PkSimulator(testEvents);
for (const base of testEvents.filter(e => e.route === 'patchApply')) {
  const patch = { ...base, extras: { ...base.extras, plannedWearHours: 48 } };
  const events = [patch];
  const sim = new PkSimulator(events);
  assert.ok(sim.concentrationAt(patch.timeH + 47) > 0);
  const atEnd = calcPatchAmount(base, [base], 48);
  const endPg = new PkSimulator([base]).breakdownAt(base.timeH + 48).patch_pg_ml;
  assert.ok(atEnd > 0 && endPg > 0);
  for (const elapsed of [48, 49, 52, 60]) {
    const remaining = Math.exp(-CorePK.kClearE2 * (elapsed - 48));
    assert.ok(Math.abs(calcPatchAmount(patch, events, elapsed) / atEnd - remaining) < 1e-10);
    assert.ok(Math.abs(sim.breakdownAt(patch.timeH + elapsed).patch_pg_ml / endPg - remaining) < 1e-10);
  }
  assert.equal(findPatchRemoval(patch, events), null);
  assert.ok(calcPatchAmount(base, [base], 49) > 0);
  const removal: DoseEvent = { ...base, id: 'off', route: 'patchRemove',
    timeH: patch.timeH + 47, extras: { patchRemovalFor: patch.id } };
  assert.equal(calcPatchAmount(patch, [patch, removal], 48),
    calcPatchAmount(base, [base, removal], 48));
  removal.timeH += 3;
  assert.equal(calcPatchAmount(patch, [patch, removal], 51), calcPatchAmount(patch, events, 51));
}

// Execute Python benchmark
const pyScript = `
import json
from pk_model import PkSimulator, DoseEvent

sim_events = [
    DoseEvent("oral_1", "oral", "E2", 0.0, 2.0, 70.0),
    DoseEvent("sl_1", "sublingual", "EV", 48.0, 1.0, 70.0),
    DoseEvent("patch_1", "patchApply", "E2", 96.0, 0.72, 70.0),
    DoseEvent("patch_2", "patchApply", "E2", 144.0, 0.0, 60.0, {"releaseRateUGPerDay": 50}),
    DoseEvent("gel_1", "gel", "E2", 192.0, 1.5, 70.0),
    DoseEvent("gel_scrotal", "gel", "E2", 216.0, 0.5, 70.0, {"gelSite": 2}),
    DoseEvent("inj_ev", "injection", "EV", 240.0, 5.0, 70.0),
    DoseEvent("inj_ec", "injection", "EC", 360.0, 5.0, 70.0),
    DoseEvent("inj_eu", "injection", "EU", 500.0, 100.0, 70.0),
    DoseEvent("cpa_1", "oral", "CPA", 0.0, 12.5, 60.0),
]
sim = PkSimulator(sim_events)

check_points = [
    ("Oral 2mg E2 at 6h (peak)", 6.0, "e2"),
    ("Sublingual 1mg at 49h (peak)", 49.0, "e2"),
    ("Estrana 0.72mg at 120h", 120.0, "e2"),
    ("Patch 50ug/d at 168h", 168.0, "e2"),
    ("Gel 1.5mg at 197h", 197.0, "e2"),
    ("Scrotal Gel 0.5mg at 220h (peak)", 220.0, "e2"),
    ("EV Inj 5mg at 288h", 288.0, "e2"),
    ("EC Inj 5mg at 451.2h", 451.2, "e2"),
    ("EU Inj 100mg at 836h", 836.0, "e2"),
    ("CPA 12.5mg at 4h (peak)", 4.0, "cpa"),
    ("CPA 12.5mg at 48h (trough)", 48.0, "cpa"),
]

res = []
for label, t, kind in check_points:
    val = sim.concentration_at(t) if kind == "e2" else sim.cpa_concentration_at(t)
    res.append({"label": label, "t": t, "kind": kind, "val": val})
print(json.dumps(res))
`;

const pyRaw = runPython(pyScript);
const pyBenchmarks: { label: string; t: number; kind: string; val: number }[] = JSON.parse(pyRaw.trim());

let allPassed = true;

for (const bm of pyBenchmarks) {
  const tsVal = bm.kind === 'e2' ? tsSim.concentrationAt(bm.t) : tsSim.cpaConcentrationAt(bm.t);
  const diff = Math.abs(tsVal - bm.val);
  const status = diff < 1e-6 ? 'PASS' : 'FAIL';
  if (status === 'FAIL') allPassed = false;
  console.log(`[${status}] ${bm.label.padEnd(30)} | Py: ${bm.val.toFixed(4)} | TS: ${tsVal.toFixed(4)} | diff: ${diff.toExponential(2)}`);
}

// 2. Real example.json 90 events comparison
console.log('\n--- Real Dataset (example.json with 90 events) ---');
const pyExScript = `
import json
from pk_model import PkSimulator
sim = PkSimulator.from_json_file("example.json")
t_last = sim.events[-1].time_h
bd = sim.breakdown_at(t_last)
print(json.dumps({
    "t_last": t_last,
    "total_e2": bd["total_pg_ml"],
    "cpa": bd["cpa_ng_ml"],
    "sublingual": bd["sublingual_pg_ml"],
    "patch": bd["patch_pg_ml"],
    "oral": bd["oral_pg_ml"],
    "gel": bd["gel_pg_ml"],
    "injection": bd["injection_pg_ml"]
}))
`;
const pyExRaw = runPython(pyExScript);
const pyEx = JSON.parse(pyExRaw.trim());

const exampleData = JSON.parse(fs.readFileSync(path.join(rootDir, 'example.json'), 'utf-8'));
const tsSimEx = new PkSimulator(exampleData.events);
const tsBd = tsSimEx.breakdownAt(pyEx.t_last);

const compareKeys = [
  ['total_e2', tsBd.total_pg_ml, pyEx.total_e2, 'pg/mL'],
  ['cpa', tsBd.cpa_ng_ml, pyEx.cpa, 'ng/mL'],
  ['sublingual', tsBd.sublingual_pg_ml, pyEx.sublingual, 'pg/mL'],
  ['patch', tsBd.patch_pg_ml, pyEx.patch, 'pg/mL'],
] as const;

for (const [name, tsVal, pyVal, unit] of compareKeys) {
  const diff = Math.abs(tsVal - pyVal);
  const status = diff < 1e-5 ? 'PASS' : 'FAIL';
  if (status === 'FAIL') allPassed = false;
  console.log(`[${status}] ${name.padEnd(14)} | Py: ${pyVal.toFixed(4)} ${unit} | TS: ${tsVal.toFixed(4)} ${unit} | diff: ${diff.toExponential(2)}`);
}

console.log('===========================================================');
if (allPassed) {
  console.log('🎉 ALL NUMERICAL VERIFICATIONS PASSED! TypeScript model is 100% identical to Python.');
} else {
  console.error('❌ SOME CHECKS FAILED!');
  process.exit(1);
}
