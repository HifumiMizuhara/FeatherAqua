import type { Entry } from '../data/doseEntry';
import { t, type MessageKey } from '../i18n';

export const sites = ['events.armTorso', 'events.thigh', 'events.scrotum'] as const;
export const durations = ['2', '5', '10', '15–20'];
const names: Record<string, MessageKey> = {
    sublingual: 'entry.sublingual', oral: 'entry.oral', injection: 'entry.injection',
    gel: 'entry.gel', patchApply: 'entry.patchApply', patchRemove: 'entry.patchRemove',
};
export function routeLabel(route: string) {
  return t(names[route]);
}
export function describe(item: Entry) {
  const { route, ester, doseMG, extras } = item;
  const label = routeLabel(route);
  if (route === 'patchRemove') return label;
  if (route === 'patchApply' && extras.releaseRateUGPerDay) return label + ' ' + extras.releaseRateUGPerDay + ' µg/d';
  let result = label + ' ' + ester + ' ' + doseMG + ' mg';
  if (route === 'gel') result += ' · ' + t(sites[Number(extras.gelSite)]) + ' ' + extras.areaCm2 + ' cm²';
  if (route === 'sublingual') result += ' · ' + (extras.sublingualTheta != null
    ? 'θ ' + extras.sublingualTheta : t('entry.minutes', { n: durations[extras.sublingualTier ?? 2] }));
  return result;
}
