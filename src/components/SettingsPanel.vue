<script setup lang="ts">
import { computed, ref } from 'vue';
import { t, localePref, setLocalePref, type LocalePref } from '../i18n';
import type { ThemePref } from '../composables/useTheme';
import { useE2Unit } from '../composables/useUnit';
import { useBackup } from '../composables/useBackup';
import { useNotifications } from '../composables/useNotifications';
import {
  Upload, Download, Trash2, Info, Languages, SunMoon, Database,
  ShieldAlert, AlertTriangle, CalendarClock, Droplets, Printer, Bell, Keyboard, Ruler,
} from 'lucide-vue-next';

const props = defineProps<{
  themePref: ThemePref;
  systemDark: boolean;
  eventCount: number;
  labCount: number;
  routineCount: number;
  customGelCount: number;
  canClear: boolean;
}>();

const emit = defineEmits<{
  (e: 'setTheme', v: ThemePref): void;
  (e: 'openImport'): void;
  (e: 'openExport'): void;
  (e: 'openRoutines'): void;
  (e: 'openGelProducts'): void;
  (e: 'openReport'): void;
  (e: 'clearAll'): void;
}>();

const { e2Unit, setE2Unit } = useE2Unit();
const { daysSinceBackup } = useBackup();
const { notificationsEnabled, isNotificationSupported, toggleNotifications } = useNotifications();
const notifDenied = ref(false);

async function onToggleNotif(checked: boolean) {
  notifDenied.value = false;
  const ok = await toggleNotifications(checked);
  if (checked && !ok) notifDenied.value = true;
}

const backupStatusText = computed(() => {
  if (daysSinceBackup.value === null) return t('backup.never');
  if (daysSinceBackup.value === 0) return t('backup.today');
  return t('backup.daysAgo', { n: daysSinceBackup.value });
});

const LOCALES: { v: LocalePref; label: string }[] = [
  { v: 'auto', label: 'Auto' },
  { v: 'ja', label: '日本語' },
  { v: 'zh', label: '中文' },
];

const systemThemeLabel = computed(() =>
  t('nav.autoTheme', { current: t(props.systemDark ? 'nav.dark' : 'nav.light') })
);

const card = 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm';
const seg = 'flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl';
const segBtn = (on: boolean) =>
  'min-h-10 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500 ' +
  (on
    ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm'
    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white');
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-2 items-start">
    <!-- Data Management -->
    <section :class="card" class="p-4 sm:p-5 space-y-3 lg:row-span-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Database class="w-4 h-4 text-indigo-500" aria-hidden="true" />
          <h2 class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('nav.data') }}</h2>
        </div>
        <span class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          {{ backupStatusText }}
        </span>
      </div>
      <p class="text-xs text-slate-500 dark:text-slate-400">
        {{ t('nav.summary', { n: eventCount, m: labCount }) }}
      </p>
      <p class="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/60 rounded-xl px-3 py-2">
        {{ t('nav.storageHint') }}
      </p>

      <div class="divide-y divide-slate-100 dark:divide-slate-800">
        <button type="button" class="w-full flex items-center gap-3 py-3 text-left group rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500" @click="emit('openImport')">
          <span class="w-9 h-9 rounded-xl bg-pink-50 dark:bg-pink-950/50 text-pink-600 dark:text-pink-300 flex items-center justify-center shrink-0"><Upload class="w-4 h-4" aria-hidden="true" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-pink-600 dark:group-hover:text-pink-400">{{ t('nav.import') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('nav.importHint') }}</span>
          </span>
        </button>
        <button type="button" class="w-full flex items-center gap-3 py-3 text-left group rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500" @click="emit('openExport')">
          <span class="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0"><Download class="w-4 h-4" aria-hidden="true" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">{{ t('nav.export') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('nav.exportHint') }}</span>
          </span>
        </button>
        <button type="button" class="w-full flex items-center gap-3 py-3 text-left group rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500" @click="emit('openRoutines')">
          <span class="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-950/50 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0"><CalendarClock class="w-4 h-4" aria-hidden="true" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-violet-600 dark:group-hover:text-violet-400">{{ t('routine.title') }} ({{ routineCount }})</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('routine.settingsHint') }}</span>
          </span>
        </button>
        <button type="button" class="w-full flex items-center gap-3 py-3 text-left group rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500" @click="emit('openGelProducts')">
          <span class="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0"><Droplets class="w-4 h-4" aria-hidden="true" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400">{{ t('calc.gelManageTitle') }} ({{ customGelCount }})</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('calc.gelManageHint') }}</span>
          </span>
        </button>
        <button type="button" class="w-full flex items-center gap-3 py-3 text-left group rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500" @click="emit('openReport')">
          <span class="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0"><Printer class="w-4 h-4" aria-hidden="true" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-rose-600 dark:group-hover:text-rose-400">{{ t('report.title') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('report.hint') }}</span>
          </span>
        </button>
      </div>

      <div class="rounded-xl border border-red-200 dark:border-red-900/60 p-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-start gap-2 min-w-0">
          <ShieldAlert class="w-4 h-4 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <div class="text-xs font-bold text-red-700 dark:text-red-400">{{ t('nav.danger') }}</div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('nav.clearHint') }}</div>
          </div>
        </div>
        <button
          type="button"
          class="flex items-center gap-1 min-h-10 px-3 py-1.5 text-xs font-semibold rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
          :disabled="!canClear"
          @click="emit('clearAll')"
        >
          <Trash2 class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('nav.clear') }}
        </button>
      </div>
    </section>

    <!-- Appearance & Units -->
    <section :class="card" class="p-4 sm:p-5 space-y-4">
      <h2 class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('nav.appearance') }}</h2>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span id="settings-unit-label" class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Ruler class="w-4 h-4 text-slate-400" aria-hidden="true" /> {{ t('nav.e2Unit') }}
        </span>
        <div :class="seg" role="radiogroup" aria-labelledby="settings-unit-label">
          <button type="button" role="radio" :aria-checked="e2Unit === 'pg/ml'" :class="segBtn(e2Unit === 'pg/ml')" @click="setE2Unit('pg/ml')">pg/mL</button>
          <button type="button" role="radio" :aria-checked="e2Unit === 'pmol/l'" :class="segBtn(e2Unit === 'pmol/l')" @click="setE2Unit('pmol/l')">pmol/L</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span id="settings-lang-label" class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Languages class="w-4 h-4 text-slate-400" aria-hidden="true" /> {{ t('metrics.language') }}
        </span>
        <div :class="seg" role="radiogroup" aria-labelledby="settings-lang-label">
          <button
            v-for="l in LOCALES"
            :key="l.v"
            type="button"
            role="radio"
            :aria-checked="localePref === l.v"
            :class="segBtn(localePref === l.v)"
            @click="setLocalePref(l.v)"
          >{{ l.v === 'auto' ? t('nav.auto') : l.label }}</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span id="settings-theme-label" class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <SunMoon class="w-4 h-4 text-slate-400" aria-hidden="true" /> {{ t('nav.theme') }}
        </span>
        <div :class="seg" role="radiogroup" aria-labelledby="settings-theme-label">
          <button type="button" role="radio" :aria-checked="themePref === 'system'" :class="segBtn(themePref === 'system')" @click="emit('setTheme', 'system')">{{ systemThemeLabel }}</button>
          <button type="button" role="radio" :aria-checked="themePref === 'light'" :class="segBtn(themePref === 'light')" @click="emit('setTheme', 'light')">{{ t('nav.light') }}</button>
          <button type="button" role="radio" :aria-checked="themePref === 'dark'" :class="segBtn(themePref === 'dark')" @click="emit('setTheme', 'dark')">{{ t('nav.dark') }}</button>
        </div>
      </div>
      <label v-if="isNotificationSupported()" class="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer min-h-10">
        <span class="flex items-center gap-2">
          <Bell class="w-4 h-4 text-slate-400" aria-hidden="true" /> {{ t('routine.notifLabel') }}
        </span>
        <span class="relative inline-flex items-center shrink-0">
          <input type="checkbox" role="switch" switch :checked="notificationsEnabled" @change="onToggleNotif(($event.target as HTMLInputElement).checked)" class="sr-only peer" />
          <span class="w-9 h-5 bg-slate-200 rounded-full dark:bg-slate-700 peer-checked:bg-indigo-600 transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-500"></span>
        </span>
      </label>
      <p v-if="isNotificationSupported()" class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{{ t('routine.notifHint') }}</p>
      <p v-if="notifDenied" class="text-[11px] text-amber-700 dark:text-amber-400">{{ t('routine.notifDenied') }}</p>
    </section>

    <!-- About & Shortcuts -->
    <section :class="card" class="p-4 sm:p-5 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-slate-100">
          <Info class="w-4 h-4 text-pink-500" aria-hidden="true" />
          <h2>{{ t('nav.about') }}</h2>
        </div>
        <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">v1.0</span>
      </div>
      <p class="font-semibold text-slate-700 dark:text-slate-300">{{ t('metrics.sources') }}</p>
      <p class="leading-relaxed">{{ t('metrics.modelDetails') }}</p>
      <p class="leading-relaxed">{{ t('metrics.calibrationDetails') }}</p>
      <div class="hidden md:flex items-start gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
        <Keyboard class="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div class="space-y-0.5">
          <span class="font-semibold text-slate-700 dark:text-slate-300">{{ t('nav.shortcutsTitle') }}</span>
          <p class="font-mono text-[10px]">N: {{ t('nav.record') }} · 1–4: {{ t('nav.main') }} · /: {{ t('events.search') }}</p>
        </div>
      </div>
      <div class="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/60 p-3 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
        <AlertTriangle class="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <span>{{ t('nav.disclaimer') }}</span>
      </div>
    </section>
  </div>
</template>
