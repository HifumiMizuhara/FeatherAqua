import { format } from 'date-fns';
import { t } from '../i18n';

export function timeHToDate(timeH: number): Date {
  return new Date(Math.round(timeH * 3600 * 1000));
}

export function dateToTimeH(date: Date): number {
  return date.getTime() / (3600 * 1000);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatTimeH(timeH: number, pattern = 'yyyy-MM-dd HH:mm'): string {
  const date = timeHToDate(timeH);
  if (pattern === 'yyyy-MM-dd HH:mm') {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  if (pattern === 'MM-dd HH:mm') {
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  if (pattern === 'HH:mm') {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  if (pattern === 'yyyy-MM-dd HH:mm:ss') {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }
  return format(date, pattern);
}

export function formatDateTimeLocalInput(date: Date): string {
  // Returns YYYY-MM-DDTHH:mm for <input type="datetime-local">
  const pad = (n: number) => n.toString().padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function parseDateTimeLocalInput(str: string): number {
  const date = new Date(str);
  return dateToTimeH(date);
}

export const ROUTE_LABELS: Record<string, { label: string; color: string; badgeClass: string }> = {
  sublingual: {
    get label() { return t('舌下含服'); },
    color: '#ec4899', // pink-500
    badgeClass: 'bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300 border-pink-200 dark:border-pink-800',
  },
  oral: {
    get label() { return t('口服吞服'); },
    color: '#f59e0b', // amber-500
    badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  patchApply: {
    get label() { return t('贴剂贴上'); },
    color: '#06b6d4', // cyan-500
    badgeClass: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800',
  },
  patchRemove: {
    get label() { return t('贴剂撕下'); },
    color: '#64748b', // slate-500
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
  gel: {
    get label() { return t('经皮凝胶'); },
    color: '#10b981', // emerald-500
    badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  injection: {
    get label() { return t('肌注/皮下'); },
    color: '#8b5cf6', // violet-500
    badgeClass: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 border-violet-200 dark:border-violet-800',
  },
};

export const ESTER_LABELS: Record<string, { name: string; full: string; defaultDose: number; unit: string }> = {
  E2: { name: 'E2', get full() { return t('17β-雌二醇 (Estradiol)'); }, defaultDose: 2.0, unit: 'mg' },
  EV: { name: 'EV', get full() { return t('戊酸雌二醇 (Progynova /补佳乐)'); }, defaultDose: 1.0, unit: 'mg' },
  EB: { name: 'EB', get full() { return t('苯甲酸雌二醇 (Benzoate)'); }, defaultDose: 2.0, unit: 'mg' },
  EC: { name: 'EC', get full() { return t('环戊丙酸雌二醇 (Cypionate)'); }, defaultDose: 5.0, unit: 'mg' },
  EN: { name: 'EN', get full() { return t('庚酸雌二醇 (Enanthate)'); }, defaultDose: 5.0, unit: 'mg' },
  EU: { name: 'EU', get full() { return t('十一酸雌二醇 (Undecylate)'); }, defaultDose: 40.0, unit: 'mg' },
  CPA: { name: 'CPA', get full() { return t('醋酸环丙孕酮 (Androcur /色普龙)'); }, defaultDose: 12.5, unit: 'mg' },
};
