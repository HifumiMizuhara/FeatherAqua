import { ref, computed } from 'vue';
import chart from './ja/chart';
import events from './ja/events';
import metrics from './ja/metrics';
import misc from './ja/misc';
import lab from './ja/lab';
import nav from './ja/nav';

/**
 * 軽量 i18n。キーは中国語(原文)そのもの。
 * - zh: キーをそのまま表示
 * - ja: ja/*.ts の辞書を引く(未訳は中国語にフォールバック)
 * プレースホルダは {name} 形式: t('上次服药: {n}天前', { n: 3 })
 */
export type Locale = 'zh' | 'ja';
export type LocalePref = 'auto' | Locale;

const PREF_KEY = 'featheraqua_locale_pref';

const JA: Record<string, string> = { ...chart, ...events, ...metrics, ...misc, ...lab, ...nav };

function detectLocale(): Locale {
  const langs =
    typeof navigator !== 'undefined'
      ? navigator.languages?.length
        ? navigator.languages
        : [navigator.language]
      : [];
  for (const l of langs) {
    const lower = (l || '').toLowerCase();
    if (lower.startsWith('ja')) return 'ja';
    if (lower.startsWith('zh')) return 'zh';
  }
  return 'ja'; // 中国語圏以外のデフォルトは日本語
}

function loadPref(): LocalePref {
  try {
    const v = localStorage.getItem(PREF_KEY);
    if (v === 'ja' || v === 'zh' || v === 'auto') return v;
  } catch {
    /* ignore */
  }
  return 'auto';
}

export const localePref = ref<LocalePref>(loadPref());
export const locale = computed<Locale>(() =>
  localePref.value === 'auto' ? detectLocale() : localePref.value
);

export function setLocalePref(p: LocalePref) {
  localePref.value = p;
  try {
    localStorage.setItem(PREF_KEY, p);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = locale.value;
}

export function t(key: string, params?: Record<string, string | number>): string {
  let s = locale.value === 'ja' ? JA[key] ?? key : key;
  if (params) {
    s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  }
  return s;
}

/** date-fns 等に渡す BCP47 タグ */
export const localeTag = computed(() => (locale.value === 'ja' ? 'ja-JP' : 'zh-CN'));
