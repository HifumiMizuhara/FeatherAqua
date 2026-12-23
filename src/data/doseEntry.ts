import type { DoseEvent, DoseEventExtras } from '../types';
import { findPatchRemoval, getPatchInstanceId, isScrotalEvent, normalizeRoute } from '../pk/pk_model';

export const DEFAULT_PATCH_WEAR_HOURS = 48;

export interface Entry {
  route: string;
  ester: string;
  doseMG: number;
  extras: DoseEventExtras;
}

export function entry(route = 'sublingual', ester = 'EV', doseMG = 1, extras: DoseEventExtras = {}): Entry {
  return { route, ester, doseMG, extras };
}

export const presets = [
  entry('sublingual', 'EV', 1, { sublingualTier: 2 }),
  entry('sublingual', 'EV', 0.5, { sublingualTier: 2 }),
  entry('oral', 'EV', 2), entry('oral', 'CPA', 12.5),
  entry('patchApply', 'E2', 0, { releaseRateUGPerDay: 50, plannedWearHours: DEFAULT_PATCH_WEAR_HOURS }),
  entry('patchRemove', 'E2', 0),
  entry('gel', 'E2', 1.5, { gelSite: 0, areaCm2: 750 }),
  entry('gel', 'E2', 0.5, { gelSite: 2, areaCm2: 50 }),
  entry('injection', 'EV', 5), entry('injection', 'EC', 5),
];

// Templates never carry event IDs, dates, weights, notes or patch associations.
export function template(e: DoseEvent | Entry): Entry {
  const route = normalizeRoute(e.route);
  const x = e.extras ?? {};
  const extras: DoseEventExtras = {};
  if (route === 'sublingual') {
    if (x.sublingualTheta != null) extras.sublingualTheta = x.sublingualTheta;
    else extras.sublingualTier = x.sublingualTier ?? 2;
  } else if (route === 'gel') {
    const site = x.gelSite ?? x.site;
    const scrotal = isScrotalEvent(e);
    extras.gelSite = scrotal ? 2 : (Number(site) === 1 || site === 'thigh' ? 1 : 0);
    extras.areaCm2 = x.areaCm2 ?? x.areaCM2 ?? (scrotal ? 50 : 750);
  } else if (route === 'patchApply') {
    if (x.releaseRateUGPerDay != null) extras.releaseRateUGPerDay = x.releaseRateUGPerDay;
    if (x.plannedWearHours != null && Number.isFinite(Number(x.plannedWearHours)) && Number(x.plannedWearHours) > 0) {
      extras.plannedWearHours = Number(x.plannedWearHours);
    }
  }
  return entry(route, e.ester, route === 'patchRemove' || extras.releaseRateUGPerDay ? 0 : e.doseMG, extras);
}

export function signature(row: Entry | DoseEvent) {
  return JSON.stringify([template(row), row.route === 'patchRemove' ? row.extras?.patchRemovalFor : null]);
}

export function recentEntries(events: DoseEvent[], nowH: number) {
  const seen = new Set<string>();
  const result: Entry[] = [];
  for (const ev of events.filter(e => e.timeH <= nowH).sort((a, b) => b.timeH - a.timeH)) {
    const row = template(ev);
    if (row.route === 'patchRemove') continue;
    const key = signature(row);
    if (!seen.has(key)) result.push(row);
    seen.add(key);
  }
  return result;
}

export function activePatches(events: DoseEvent[], timeH: number, editingId?: string) {
  const history = events.filter(e => e.id !== editingId && e.timeH <= timeH);
  return history.filter(e => normalizeRoute(e.route) === 'patchApply' && !findPatchRemoval(e, history))
    .sort((a, b) => b.timeH - a.timeH);
}

export function duplicateExists(events: DoseEvent[], batch: DoseEvent[]) {
  const ids = new Set(batch.map(e => e.id));
  const key = (e: DoseEvent) => Math.floor(Math.round(e.timeH * 3600000) / 60000) + ':' + signature(e);
  const seen = new Set(events.filter(e => !ids.has(e.id)).map(key));
  return batch.some(e => {
    const k = key(e);
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
}

export function makeEvent(row: Entry, timeH: number, weightKG: number, previous?: DoseEvent): DoseEvent {
  const id = previous?.id ?? 'dose_' + crypto.getRandomValues(new Uint32Array(4)).join('_');
  const prevExtras = previous && normalizeRoute(previous.route) === row.route ? previous.extras : {};
  const extras: DoseEventExtras = { ...prevExtras, ...row.extras };
  if (row.route === 'patchApply') {
    extras.patchInstanceId = previous ? getPatchInstanceId(previous) : id;
    if (extras.plannedWearHours === undefined) delete extras.plannedWearHours;
  }
  if (row.route === 'sublingual' && row.extras.sublingualTheta == null) delete extras.sublingualTheta;
  if (typeof extras.note === 'string') {
    const trimmed = extras.note.trim();
    if (trimmed) extras.note = trimmed;
    else delete extras.note;
  }
  return { ...previous, ...row, id, timeH, weightKG, extras };
}
