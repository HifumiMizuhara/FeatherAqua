import { ref, computed } from 'vue';

export type ThemePref = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'featheraqua_theme_pref';
const LEGACY_KEY = 'featheraqua_theme_dark';

function getSystemDark(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readStoredPref(): ThemePref {
  if (typeof localStorage === 'undefined') return 'system';
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === 'true' || legacy === 'false') {
      const migrated: ThemePref = legacy === 'true' ? 'dark' : 'light';
      localStorage.setItem(STORAGE_KEY, migrated);
      localStorage.removeItem(LEGACY_KEY);
      return migrated;
    }
  } catch {
    /* session only */
  }
  return 'system';
}

const themePref = ref<ThemePref>('system');
const systemDark = ref<boolean>(false);
let initialized = false;

const isDark = computed<boolean>(() =>
  themePref.value === 'system' ? systemDark.value : themePref.value === 'dark'
);

function applyDom() {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', themePref.value === 'system' ? 'light dark' : themePref.value);
  }
  document.documentElement.classList.toggle('dark', isDark.value);
}

function persist(pref: ThemePref) {
  try {
    if (pref === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* session only */
  }
}

export function setThemePref(pref: ThemePref) {
  themePref.value = pref;
  persist(pref);
  applyDom();
}

/**
 * Two-state header toggle following modern-web-guidance:
 * flip opposite of currently rendered scheme; if it matches the current OS
 * preference, remove the stored override so it reverts to following the OS.
 * Never retroactively clears an explicit override on OS theme changes.
 */
export function toggleTheme() {
  const target: 'light' | 'dark' = isDark.value ? 'light' : 'dark';
  const matchesSystem = target === (getSystemDark() ? 'dark' : 'light');
  setThemePref(matchesSystem ? 'system' : target);
}

export function useTheme() {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    systemDark.value = mq.matches;
    themePref.value = readStoredPref();
    applyDom();

    mq.addEventListener('change', (e) => {
      systemDark.value = e.matches;
      applyDom();
    });

    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY || e.key === LEGACY_KEY || e.key === null) {
        themePref.value = readStoredPref();
        applyDom();
      }
    });
  }

  return {
    themePref,
    systemDark,
    isDark,
    setThemePref,
    toggleTheme,
  };
}
