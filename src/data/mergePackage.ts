import type { FullHRTJson, DoseEvent, LabResult, GelProduct, SymptomLog, Routine } from '../types';
import { signature } from './doseEntry';
import { SCHEMA_VERSION } from './repairPackage';

export interface MergeResult {
  merged: FullHRTJson;
  stats: {
    eventsAdded: number;
    eventsSkipped: number;
    labsAdded: number;
    labsSkipped: number;
    symptomsAdded: number;
    routinesAdded: number;
    gelProductsAdded: number;
  };
}

function eventSemanticKey(e: DoseEvent): string {
  return `${Math.floor(Math.round(e.timeH * 3600000) / 60000)}:${signature(e)}`;
}

function labSemanticKey(l: LabResult): string {
  return `${Math.floor(Math.round(l.timeH * 3600000) / 60000)}:${l.concValue}:${l.unit}`;
}

/**
 * Merge incoming backup data into the current package without duplicating
 * records that share an identical ID or exact minute+payload signature.
 */
export function mergePackages(current: FullHRTJson, incoming: FullHRTJson): MergeResult {
  const existingEventIds = new Set(current.events.map((e) => e.id));
  const existingEventKeys = new Set(current.events.map(eventSemanticKey));
  const events: DoseEvent[] = [...current.events];
  let eventsAdded = 0;
  let eventsSkipped = 0;

  for (const ev of incoming.events) {
    const key = eventSemanticKey(ev);
    if (existingEventIds.has(ev.id) || existingEventKeys.has(key)) {
      eventsSkipped++;
      continue;
    }
    existingEventIds.add(ev.id);
    existingEventKeys.add(key);
    events.push(ev);
    eventsAdded++;
  }
  events.sort((a, b) => a.timeH - b.timeH);

  const curLabs: LabResult[] = current.labResults ?? [];
  const existingLabIds = new Set(curLabs.map((l) => l.id));
  const existingLabKeys = new Set(curLabs.map(labSemanticKey));
  const labResults: LabResult[] = [...curLabs];
  let labsAdded = 0;
  let labsSkipped = 0;

  for (const lab of (incoming.labResults ?? []) as LabResult[]) {
    const key = labSemanticKey(lab);
    if (existingLabIds.has(lab.id) || existingLabKeys.has(key)) {
      labsSkipped++;
      continue;
    }
    existingLabIds.add(lab.id);
    existingLabKeys.add(key);
    labResults.push(lab);
    labsAdded++;
  }
  labResults.sort((a, b) => a.timeH - b.timeH);

  const curSymptoms: SymptomLog[] = current.symptomLogs ?? [];
  const existingSymptomIds = new Set(curSymptoms.map((s) => s.id));
  const symptomLogs: SymptomLog[] = [...curSymptoms];
  let symptomsAdded = 0;
  for (const s of incoming.symptomLogs ?? []) {
    if (existingSymptomIds.has(s.id)) continue;
    existingSymptomIds.add(s.id);
    symptomLogs.push(s);
    symptomsAdded++;
  }
  symptomLogs.sort((a, b) => a.timeH - b.timeH);

  const curGel: GelProduct[] = current.gelProducts ?? [];
  const existingGelIds = new Set(curGel.map((g) => g.id));
  const gelProducts: GelProduct[] = [...curGel];
  let gelProductsAdded = 0;
  for (const g of incoming.gelProducts ?? []) {
    if (existingGelIds.has(g.id)) continue;
    existingGelIds.add(g.id);
    gelProducts.push(g);
    gelProductsAdded++;
  }

  const curSettings = current.settings ?? {};
  const inSettings = incoming.settings ?? {};

  const curFavs: unknown[][] = Array.isArray(curSettings.doseFavorites) ? curSettings.doseFavorites : [];
  const inFavs: unknown[][] = Array.isArray(inSettings.doseFavorites) ? inSettings.doseFavorites : [];
  const favKeys = new Set(curFavs.map((g) => JSON.stringify(g)));
  const mergedFavs = [...curFavs];
  for (const g of inFavs) {
    const k = JSON.stringify(g);
    if (!favKeys.has(k)) {
      favKeys.add(k);
      mergedFavs.push(g);
    }
  }

  const curRoutines: Routine[] = Array.isArray(curSettings.routines) ? curSettings.routines : [];
  const inRoutines: Routine[] = Array.isArray(inSettings.routines) ? inSettings.routines : [];
  const routineIds = new Set(curRoutines.map((r) => r.id));
  const mergedRoutines = [...curRoutines];
  let routinesAdded = 0;
  for (const r of inRoutines) {
    if (!routineIds.has(r.id)) {
      routineIds.add(r.id);
      mergedRoutines.push(r);
      routinesAdded++;
    }
  }

  const mergedSettings: Record<string, any> = {
    ...curSettings,
    ...(mergedFavs.length ? { doseFavorites: mergedFavs } : {}),
    ...(mergedRoutines.length ? { routines: mergedRoutines } : {}),
  };

  const merged: FullHRTJson = {
    format: 'transmtf-hrt-tracker',
    ...current,
    schemaVersion: SCHEMA_VERSION,
    events,
    labResults,
    settings: mergedSettings,
  };
  if (gelProducts.length > 0) merged.gelProducts = gelProducts;
  if (symptomLogs.length > 0) merged.symptomLogs = symptomLogs;

  return {
    merged,
    stats: {
      eventsAdded,
      eventsSkipped,
      labsAdded,
      labsSkipped,
      symptomsAdded,
      routinesAdded,
      gelProductsAdded,
    },
  };
}
