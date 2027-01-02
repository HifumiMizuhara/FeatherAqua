import { repairPackage, SCHEMA_VERSION } from './repairPackage';
import { template } from './doseEntry';
import type { FullHRTJson, DoseEvent, LabResult, GelProduct, Routine, SymptomLog } from '../types';
import { ROUTE_ALLOWED_ESTERS } from '../types/routes';
import { normalizeRoute } from '../pk/pk_model';
import { isCalibrationModel } from '../pk/calibration';

type Row = Record<string, unknown>;

function object(value: unknown, path: string): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(path);
  return value as Row;
}

function numeric(value: unknown, path: string, positive = false): number {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || (positive && n <= 0)) throw Error(path);
  return n;
}

function time(value: unknown, path: string) {
  const h = numeric(value, path);
  if (!Number.isFinite(new Date(h * 3600000).getTime())) throw Error(path);
  return h;
}

function uniqueId(id: unknown, seen: Set<string>, path: string) {
  if (typeof id !== 'string' || !id.trim() || seen.has(id)) throw Error(path);
  seen.add(id);
  return id;
}

function dose(value: unknown, path: string, seen: Set<string>): DoseEvent {
  const e = object(value, path);
  const id = uniqueId(e.id, seen, path + '.id');
  const route = typeof e.route === 'string' ? normalizeRoute(e.route) : '';
  if (!Object.hasOwnProperty.call(ROUTE_ALLOWED_ESTERS, route)) throw Error(path + '.route');
  const ester = e.ester;
  if (typeof ester !== 'string' || !ROUTE_ALLOWED_ESTERS[route].includes(ester)) throw Error(path + '.ester');
  const timeH = time(e.timeH, path + '.timeH');
  const weightKG = numeric(e.weightKG, path + '.weightKG', true);
  const doseMG = numeric(e.doseMG, path + '.doseMG');
  const extras = e.extras === undefined ? {} : { ...object(e.extras, path + '.extras') };
  if (extras.areaCM2 !== undefined && extras.areaCm2 === undefined) extras.areaCm2 = extras.areaCM2;
  for (const key of ['releaseRateUGPerDay', 'areaCm2', 'plannedWearHours']) {
    if (key in extras) extras[key] = numeric(extras[key], path + '.extras.' + key, true);
  }
  for (const key of ['patchRemovalFor', 'patchInstanceId', 'note']) {
    if (key in extras && typeof extras[key] !== 'string') throw Error(path + '.extras.' + key);
  }
  if ('gelSite' in extras) {
    const site = extras.gelSite;
    if (typeof site === 'number' ? ![0, 1, 2].includes(site) : typeof site !== 'string' || !site.trim()) {
      throw Error(path + '.extras.gelSite');
    }
  }
  if ('sublingualTier' in extras) {
    const tier = numeric(extras.sublingualTier, path + '.extras.sublingualTier');
    if (![0, 1, 2, 3].includes(tier)) throw Error(path + '.extras.sublingualTier');
    extras.sublingualTier = tier;
  }
  if ('sublingualTheta' in extras) {
    const theta = numeric(extras.sublingualTheta, path + '.extras.sublingualTheta');
    if (theta < 0 || theta > 1) throw Error(path + '.extras.sublingualTheta');
    extras.sublingualTheta = theta;
  }
  if (doseMG < 0 || (doseMG === 0 && route !== 'patchRemove' &&
      !(route === 'patchApply' && extras.releaseRateUGPerDay))) throw Error(path + '.doseMG');
  return { ...e, id, route, ester, timeH, doseMG, weightKG, extras };
}

function parseGelProduct(value: unknown, path: string, seen: Set<string>): GelProduct {
  const g = object(value, path);
  const id = uniqueId(g.id, seen, path + '.id');
  if (typeof g.name !== 'string' || !g.name.trim()) throw Error(path + '.name');
  const mgPerUnit = numeric(g.mgPerUnit, path + '.mgPerUnit', true);
  if (typeof g.unitLabel !== 'string' || !g.unitLabel.trim()) throw Error(path + '.unitLabel');
  const out: GelProduct = { ...g, id, name: g.name.trim(), mgPerUnit, unitLabel: g.unitLabel.trim() };
  if (g.defaultSite !== undefined) {
    const site = numeric(g.defaultSite, path + '.defaultSite');
    if (![0, 1, 2].includes(site)) throw Error(path + '.defaultSite');
    out.defaultSite = site;
  }
  if (g.defaultAreaCm2 !== undefined) out.defaultAreaCm2 = numeric(g.defaultAreaCm2, path + '.defaultAreaCm2', true);
  return out;
}

function parseRoutine(value: unknown, path: string, seen: Set<string>): Routine {
  const r = object(value, path);
  const id = uniqueId(r.id, seen, path + '.id');
  if (typeof r.label !== 'string') throw Error(path + '.label');
  const intervalHours = numeric(r.intervalHours, path + '.intervalHours', true);
  const startTimeH = time(r.startTimeH, path + '.startTimeH');
  if (typeof r.enabled !== 'boolean') throw Error(path + '.enabled');
  if (!Array.isArray(r.entries) || !r.entries.length) throw Error(path + '.entries');
  const entries = r.entries.map((row, j) =>
    template(dose({ ...object(row, `${path}.entries[${j}]`), id: 'template', timeH: 0, weightKG: 60 }, `${path}.entries[${j}]`, new Set()))
  );
  const out: Routine = { id, label: r.label, entries, intervalHours, startTimeH, enabled: r.enabled };
  if (r.skippedThroughH !== undefined) out.skippedThroughH = time(r.skippedThroughH, path + '.skippedThroughH');
  return out;
}

function parseSymptomLog(value: unknown, path: string, seen: Set<string>): SymptomLog {
  const s = object(value, path);
  const id = uniqueId(s.id, seen, path + '.id');
  const timeH = time(s.timeH, path + '.timeH');
  const mood = numeric(s.mood, path + '.mood');
  if (!Number.isInteger(mood) || mood < 1 || mood > 5) throw Error(path + '.mood');
  if (!Array.isArray(s.tags) || s.tags.some((t) => typeof t !== 'string')) throw Error(path + '.tags');
  const out: SymptomLog = { id, timeH, mood, tags: s.tags as string[] };
  if (s.note !== undefined) {
    if (typeof s.note !== 'string') throw Error(path + '.note');
    out.note = s.note;
  }
  return out;
}

const BIOMARKER_NUM_KEYS = ['t', 'lh', 'fsh', 'shbg', 'prl', 'e1', 'alt', 'ast'] as const;

export function parsePackage(text: string, repairs: string[] = []): FullHRTJson {
  let parsed: unknown;
  try { parsed = JSON.parse(text.trim()); } catch { throw Error('JSON'); }
  if (Array.isArray(parsed) && parsed.length > 0) {
    parsed = { events: parsed };
    repairs.push('events');
  }
  const root = object(parsed, 'JSON');
  // Flatten wrapped backups without keeping a second, stale copy of the records.
  const { data: nested, ...metadata } = root;
  const data = root.events === undefined && nested !== undefined
    ? { ...metadata, ...object(nested, 'data') } : root;
  repairPackage(data, repairs);
  if (data.format !== undefined && data.format !== 'transmtf-hrt-tracker') throw Error('format');
  if (data.schemaVersion !== SCHEMA_VERSION) throw Error('schemaVersion');
  if (!Array.isArray(data.events)) throw Error('events');
  if (data.labResults !== undefined && !Array.isArray(data.labResults)) throw Error('labResults');
  if (data.gelProducts !== undefined && !Array.isArray(data.gelProducts)) throw Error('gelProducts');
  if (data.symptomLogs !== undefined && !Array.isArray(data.symptomLogs)) throw Error('symptomLogs');
  const settings = data.settings === undefined ? {} : object(data.settings, 'settings');
  if (settings.doseFavorites !== undefined) {
    if (!Array.isArray(settings.doseFavorites)) throw Error('settings.doseFavorites');
    settings.doseFavorites = settings.doseFavorites.map((group, i) => {
      const path = `settings.doseFavorites[${i}]`;
      if (!Array.isArray(group) || !group.length) throw Error(path);
      return group.map((row, j) => {
        const field = `${path}[${j}]`;
        return template(dose({ ...object(row, field), id: 'template', timeH: 0, weightKG: 60 }, field, new Set()));
      });
    });
  }
  if (settings.routines !== undefined) {
    if (!Array.isArray(settings.routines)) throw Error('settings.routines');
    const routineIds = new Set<string>();
    settings.routines = settings.routines.map((r, i) => parseRoutine(r, `settings.routines[${i}]`, routineIds));
  }
  const c = settings.calibration === undefined ? {} : object(settings.calibration, 'settings.calibration');
  if (c.enabled !== undefined && typeof c.enabled !== 'boolean') throw Error('settings.calibration.enabled');
  for (const model of [c.model, settings.calibrationModel]) {
    if (model !== undefined && !isCalibrationModel(model)) throw Error('settings.calibrationModel');
  }
  for (const mode of [c.mode, settings.calibrationMode]) {
    if (mode !== undefined && mode !== 'causal' && mode !== 'retrospective') throw Error('settings.calibrationMode');
  }

  const eventIds = new Set<string>();
  const labIds = new Set<string>();
  const gelIds = new Set<string>();
  const symptomIds = new Set<string>();
  const errors: string[] = [];
  function rows<T>(items: unknown[], parse: (item: unknown, index: number) => T): T[] {
    const result: T[] = [];
    items.forEach((item, index) => {
      try { result.push(parse(item, index)); }
      catch (e) { errors.push((e as Error).message); }
    });
    return result;
  }
  const events = rows(data.events, (item, i) => dose(item, `events[${i}]`, eventIds));
  const labResults = rows(data.labResults ?? [], (item, i): LabResult => {
    const path = `labResults[${i}]`;
    const lab = object(item, path);
    const id = uniqueId(lab.id, labIds, path + '.id');
    const timeH = time(lab.timeH, path + '.timeH');
    const concValue = numeric(lab.concValue, path + '.concValue', true);
    const unit = lab.unit;
    if (unit !== 'pg/ml' && unit !== 'pmol/l') throw Error(path + '.unit');
    if (lab.excluded !== undefined && typeof lab.excluded !== 'boolean') throw Error(path + '.excluded');
    if (lab.assay !== undefined && lab.assay !== 'lcms' && lab.assay !== 'eclia' && lab.assay !== 'other') {
      throw Error(path + '.assay');
    }
    if (lab.note !== undefined && typeof lab.note !== 'string') throw Error(path + '.note');
    let biomarkers: LabResult['biomarkers'];
    if (lab.biomarkers !== undefined) {
      const bm = object(lab.biomarkers, path + '.biomarkers');
      const parsedBm: Record<string, unknown> = {};
      for (const k of BIOMARKER_NUM_KEYS) {
        if (bm[k] !== undefined) parsedBm[k] = numeric(bm[k], `${path}.biomarkers.${k}`, false);
      }
      if (bm.tUnit !== undefined) {
        if (bm.tUnit !== 'ng/dl' && bm.tUnit !== 'nmol/l' && bm.tUnit !== 'ng/ml') {
          throw Error(`${path}.biomarkers.tUnit`);
        }
        parsedBm.tUnit = bm.tUnit;
      }
      biomarkers = parsedBm as LabResult['biomarkers'];
    }
    const result: LabResult = { ...lab, id, timeH, concValue, unit };
    if (biomarkers !== undefined) result.biomarkers = biomarkers;
    return result;
  });
  const gelProducts = data.gelProducts !== undefined
    ? rows(data.gelProducts, (item, i) => parseGelProduct(item, `gelProducts[${i}]`, gelIds))
    : undefined;
  const symptomLogs = data.symptomLogs !== undefined
    ? rows(data.symptomLogs, (item, i) => parseSymptomLog(item, `symptomLogs[${i}]`, symptomIds))
    : undefined;

  if (errors.length) throw Error(errors.join('\n'));
  const output: FullHRTJson = { format: 'transmtf-hrt-tracker', ...data, schemaVersion: SCHEMA_VERSION, events, labResults, settings };
  if (gelProducts !== undefined) output.gelProducts = gelProducts;
  if (symptomLogs !== undefined) output.symptomLogs = symptomLogs;
  return output;
}
