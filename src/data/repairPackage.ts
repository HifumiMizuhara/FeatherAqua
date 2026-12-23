import { normalizeRoute } from '../pk/pk_model';

type Row = Record<string, unknown>;
export const SCHEMA_VERSION = 2;
function isRow(x: unknown): x is Row {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

function blank(v: unknown) {
  return v == null || (typeof v === 'string' && !v.trim());
}

// Only migrate the freshly parsed JSON. Never discard a row or infer a dose,
// weight or timestamp from a different event. Strict validation runs afterwards.
export function repairPackage(data: Row, repairs: string[]) {
  function set(row: Row, key: string, value: unknown, path = '') {
    if (value !== row[key]) {
      row[key] = value;
      repairs.push(path ? path + '.' + key : key);
    }
  }

  function alias(row: Row, key: string, aliases: string[], path = '') {
    if (!blank(row[key])) return;
    const matches = aliases.filter(k => !blank(row[k]));
    if (!matches.length) return;
    const value = row[matches[0]];
    if (matches.some(k => row[k] !== value)) throw Error(path + '.' + key);
    set(row, key, value, path);
    for (const k of matches) delete row[k];
  }

  alias(data, 'events', ['doseEvents', 'dose_events']);
  alias(data, 'labResults', ['lab_results']);
  if (typeof data.schemaVersion === 'string' && /^[12](?:\.0+)?$/.test(data.schemaVersion.trim()))
    set(data, 'schemaVersion', Number(data.schemaVersion));
  if (typeof data.format === 'string') set(data, 'format', data.format.trim().toLowerCase());
  for (const key of ['settings','schemaVersion','format','labResults']) {
    if (data[key] === null) {
      delete data[key];
      repairs.push(key);
    }
  }

  if (data.schemaVersion === undefined || data.schemaVersion === 1) {
    if (Array.isArray(data.gelProducts)) {
      data.gelProducts.forEach((gel, i) => {
        if (!isRow(gel)) return;
        const path = `gelProducts[${i}]`;
        // A concentration defines mg per mL, never mg per pump.
        if (gel.mgPerUnit === undefined && !blank(gel.concentrationMGmL)
            && (blank(gel.unitLabel) || gel.unitLabel === 'mL')) {
          alias(gel, 'mgPerUnit', ['concentrationMGmL'], path);
          set(gel, 'unitLabel', 'mL', path);
        }
        alias(gel, 'defaultAreaCm2', ['defaultAreaCM2'], path);
      });
    }
    set(data, 'schemaVersion', SCHEMA_VERSION);
  }

  function normalizeDose(row: Row, path: string) {
    alias(row, 'doseMG', ['doseMg', 'dose_mg'], path);
    alias(row, 'weightKG', ['weightKg', 'weight_kg'], path);
    if (typeof row.route === 'string') set(row, 'route', normalizeRoute(row.route), path);
    const originalEster = row.ester;
    if (typeof row.ester === 'string') set(row, 'ester', row.ester.trim().toUpperCase(), path);
    if (row.extras === null) set(row, 'extras', {}, path);
    const x = isRow(row.extras) ? row.extras : {};
    const xp = path + '.extras';
    alias(x, 'areaCm2', ['areaCM2', 'area_cm2'], xp);
    alias(x, 'releaseRateUGPerDay', ['releaseRateUgPerDay', 'release_rate_ug_per_day'], xp);
    for (const key of ['patchInstanceId','patchRemovalFor']) {
      if (typeof x[key] === 'number' && Number.isSafeInteger(x[key])) set(x, key, String(x[key]), xp);
    }
    for (const key of ['sublingualTheta','sublingualTier','areaCm2','gelSite','releaseRateUGPerDay','patchInstanceId','patchRemovalFor']) {
      if (x[key] === null) {
        delete x[key];
        repairs.push(xp + '.' + key);
      }
    }
    // Legacy rate-based patches used the form's default ester. The simulator
    // uses the release rate directly. Dose-based patches DO depend on ester.
    const rate = x.releaseRateUGPerDay;
    const ratePatch = row.route === 'patchApply' && (typeof rate === 'number' || typeof rate === 'string') && Number(rate) > 0;
    if (row.route === 'patchRemove' || ratePatch) {
      if (blank(row.ester) || row.ester === 'EV') {
        if (!blank(row.ester) && row.legacyEster === undefined) row.legacyEster = originalEster;
        set(row, 'ester', 'E2', path);
      }
      if (blank(row.doseMG)) set(row, 'doseMG', 0, path);
    }
  }

  for (const key of ['events','labResults']) {
    const items = data[key];
    if (!Array.isArray(items)) continue;
    const used = new Set(items.filter(isRow).map(r => String(r.id)));
    items.forEach((row, i) => {
      if (!isRow(row)) return;
      const path = key + '[' + i + ']';
      if (blank(row.id)) {
        let id = 'recovered_' + key + '_' + i;
        while (used.has(id)) id += '_';
        used.add(id);
        set(row, 'id', id, path);
      } else if (typeof row.id === 'number' && Number.isSafeInteger(row.id)) {
        set(row, 'id', String(row.id), path);
      }
      alias(row, 'timeH', ['time_h'], path);
      if (blank(row.timeH) && typeof row.timestampMs === 'number' && Number.isSafeInteger(row.timestampMs))
        set(row, 'timeH', row.timestampMs / 3600000, path);
      if (key === 'events') normalizeDose(row, path);
      else {
        alias(row, 'concValue', ['conc_value'], path);
        if (typeof row.unit === 'string') set(row, 'unit', row.unit.toLowerCase().replace(/\s/g,''), path);
      }
    });
  }

  if (!isRow(data.settings)) return;
  const settings = data.settings;
  if (Array.isArray(settings.doseFavorites)) {
    settings.doseFavorites.forEach((group, i) => {
      if (Array.isArray(group)) group.forEach((row, j) => {
        if (isRow(row)) normalizeDose(row, 'settings.doseFavorites[' + i + '][' + j + ']');
      });
    });
  }
  function normalizeSetting(row: Row, key: string, path: string) {
    const value = row[key];
    if (typeof value === 'string') set(row, key, value.trim().toLowerCase().replace(/_/g, '-'), path);
    if (value === null) {
      delete row[key];
      repairs.push(path + '.' + key);
    }
  }
  for (const k of ['calibrationModel','calibrationMode']) normalizeSetting(settings, k, 'settings');
  if (settings.calibration === null) {
    delete settings.calibration;
    repairs.push('settings.calibration');
  }
  const c = settings.calibration;
  if (isRow(c)) {
    for (const k of ['model','mode']) normalizeSetting(c, k, 'settings.calibration');
    if (c.enabled === 'false' || c.enabled === 'true') set(c, 'enabled', c.enabled === 'true', 'settings.calibration');
  }
}
