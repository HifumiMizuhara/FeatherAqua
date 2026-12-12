import { repairPackage } from './repairPackage';
import { template } from './doseEntry';
import type { FullHRTJson, DoseEvent, LabResult } from '../types';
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
  for (const key of ['releaseRateUGPerDay', 'areaCm2']) {
    if (key in extras) extras[key] = numeric(extras[key], path + '.extras.' + key, true);
  }
  for (const key of ['patchRemovalFor', 'patchInstanceId']) {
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
  if (data.schemaVersion !== undefined && data.schemaVersion !== 1) throw Error('schemaVersion');
  if (!Array.isArray(data.events)) throw Error('events');
  if (data.labResults !== undefined && !Array.isArray(data.labResults)) throw Error('labResults');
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
    return { ...lab, id, timeH, concValue, unit };
  });
  if (errors.length) throw Error(errors.join('\n'));
  return { format: 'transmtf-hrt-tracker', schemaVersion: 1, ...data, events, labResults, settings };
}
