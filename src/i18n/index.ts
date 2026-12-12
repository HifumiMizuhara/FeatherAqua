import { ref } from 'vue';
import { createI18n } from 'vue-i18n';
import ja from './ja';
import zh from './zh';

type Messages = typeof ja;
export type MessageKey = {
  [Group in keyof Messages]: `${Group}.${keyof Messages[Group] & string}`
}[keyof Messages];

export type Locale = 'zh' | 'ja';
export type LocalePref = 'auto' | Locale;

const PREF_KEY = 'featheraqua_locale_pref';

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

function resolveLocale(pref: LocalePref): Locale {
  return pref === 'auto' ? detectLocale() : pref;
}

export const i18n = createI18n({
  legacy: false,
  locale: resolveLocale(localePref.value),
  fallbackLocale: 'ja',
  messages: { ja, zh } satisfies Record<Locale, Messages>,
});

export const { locale } = i18n.global;
export const t: (key: MessageKey, params?: Record<string, string | number>) => string = i18n.global.t;

export function setLocalePref(p: LocalePref) {
  localePref.value = p;
  locale.value = resolveLocale(p);
  try {
    localStorage.setItem(PREF_KEY, p);
  } catch {
    /* ignore */
  }
}
