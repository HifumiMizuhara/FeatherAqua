import type { DoseEvent, FullHRTJson, LabResult, Routine } from '../types';
import { findPatchRemoval, normalizeRoute } from '../pk/pk_model';
import { convertToPgMl } from '../pk/calibration';
import { formatTimeH, timeHToDate } from '../utils/formatters';
import { describe } from '../utils/entryLabels';
import { DEFAULT_PATCH_WEAR_HOURS } from './doseEntry';

function csvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportEventsCsv(events: DoseEvent[]) {
  const headers = [
    'id',
    'datetime_local',
    'timeH',
    'route',
    'ester',
    'doseMG',
    'releaseRateUGPerDay',
    'plannedWearHours',
    'sublingualTier',
    'sublingualTheta',
    'gelSite',
    'areaCm2',
    'weightKG',
    'patchInstanceId',
    'patchRemovalFor',
    'note',
  ];
  const sorted = [...events].sort((a, b) => a.timeH - b.timeH);
  const lines = [
    headers.join(','),
    ...sorted.map((ev) => {
      const x = ev.extras ?? {};
      return [
        ev.id,
        formatTimeH(ev.timeH, 'yyyy-MM-dd HH:mm'),
        ev.timeH,
        ev.route,
        ev.ester,
        ev.doseMG,
        x.releaseRateUGPerDay ?? '',
        x.plannedWearHours ?? '',
        x.sublingualTier ?? '',
        x.sublingualTheta ?? '',
        x.gelSite ?? x.site ?? '',
        x.areaCm2 ?? x.areaCM2 ?? '',
        ev.weightKG,
        x.patchInstanceId ?? '',
        x.patchRemovalFor ?? '',
        x.note ?? '',
      ].map(csvCell).join(',');
    }),
  ];
  const bom = '\uFEFF';
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadBlob(bom + lines.join('\r\n'), `featheraqua-events-${dateTag}.csv`, 'text/csv;charset=utf-8');
}

export function exportLabsCsv(labs: LabResult[]) {
  const headers = [
    'id',
    'datetime_local',
    'timeH',
    'concValue',
    'unit',
    'e2_pg_ml',
    'assay',
    'excluded',
    'T',
    'T_unit',
    'LH',
    'FSH',
    'SHBG',
    'PRL',
    'E1',
    'ALT',
    'AST',
    'note',
  ];
  const sorted = [...labs].sort((a, b) => a.timeH - b.timeH);
  const lines = [
    headers.join(','),
    ...sorted.map((l) => {
      const bm = l.biomarkers ?? {};
      return [
        l.id,
        formatTimeH(l.timeH, 'yyyy-MM-dd HH:mm'),
        l.timeH,
        l.concValue,
        l.unit,
        convertToPgMl(l.concValue, l.unit).toFixed(2),
        l.assay ?? '',
        l.excluded ? 'true' : 'false',
        bm.t ?? '',
        bm.tUnit ?? '',
        bm.lh ?? '',
        bm.fsh ?? '',
        bm.shbg ?? '',
        bm.prl ?? '',
        bm.e1 ?? '',
        bm.alt ?? '',
        bm.ast ?? '',
        l.note ?? '',
      ].map(csvCell).join(',');
    }),
  ];
  const bom = '\uFEFF';
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadBlob(bom + lines.join('\r\n'), `featheraqua-labs-${dateTag}.csv`, 'text/csv;charset=utf-8');
}

function icsDateUtc(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function exportPackageJson(pkg: FullHRTJson) {
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadBlob(JSON.stringify(pkg, null, 2), `hrt-tracker-export-${dateTag}.json`, 'application/json');
}

const alarm = (summary: string) =>
  ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', `DESCRIPTION:${icsEscape(summary)}`, 'END:VALARM'];

export function scheduleIcs(routines: Routine[], events: DoseEvent[], nowH = Date.now() / 3600000): string {
  const stamp = icsDateUtc(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FeatherAqua//HRT PK Simulator//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const r of routines) {
    if (!r.enabled) continue;
    const start = timeHToDate(r.startTimeH);
    const end = new Date(start.getTime() + 15 * 60000);
    const summary = r.label.trim() || r.entries.map(describe).join(' + ');
    const rrule = r.intervalHours % 24 === 0
      ? `FREQ=DAILY;INTERVAL=${r.intervalHours / 24}`
      : `FREQ=HOURLY;INTERVAL=${Math.max(1, Math.round(r.intervalHours))}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:routine-${r.id}@featheraqua`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDateUtc(start)}`,
      `DTEND:${icsDateUtc(end)}`,
      `RRULE:${rrule}`,
      `SUMMARY:${icsEscape(summary)}`,
      `DESCRIPTION:${icsEscape(r.entries.map(describe).join(' + '))}`,
      ...alarm(summary),
      'END:VEVENT'
    );
  }

  // Also export planned removal deadlines for currently active patches
  const active = events.filter((e) => {
    if (normalizeRoute(e.route) !== 'patchApply' || e.timeH > nowH) return false;
    const rem = findPatchRemoval(e, events);
    return !rem || rem.timeH > nowH;
  });
  for (const p of active) {
    const wearH = Number(p.extras?.plannedWearHours) > 0 ? Number(p.extras?.plannedWearHours) : DEFAULT_PATCH_WEAR_HOURS;
    const due = timeHToDate(p.timeH + wearH);
    const end = new Date(due.getTime() + 15 * 60000);
    const rate = p.extras?.releaseRateUGPerDay;
    const label = rate ? `Patch ${rate} µg/d` : `${p.ester} ${p.doseMG}mg`;
    const summary = `Patch Removal: ${label} (${wearH}h)`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:patch-due-${p.id}@featheraqua`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDateUtc(due)}`,
      `DTEND:${icsDateUtc(end)}`,
      `SUMMARY:${icsEscape(summary)}`,
      ...alarm(summary),
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function exportScheduleIcs(routines: Routine[], events: DoseEvent[]) {
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadBlob(scheduleIcs(routines, events), `featheraqua-schedule-${dateTag}.ics`, 'text/calendar;charset=utf-8');
}
