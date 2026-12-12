<script setup lang="ts">
import { t, localePref, setLocalePref, type LocalePref } from '../i18n';
import { Upload, Download, Sparkles, Trash2, Info, Languages, SunMoon, Database, ShieldAlert } from 'lucide-vue-next';

defineProps<{
  darkMode: boolean;
  demo: boolean;
  eventCount: number;
  labCount: number;
}>();

const emit = defineEmits<{
  (e: 'setDark', v: boolean): void;
  (e: 'openImport'): void;
  (e: 'openExport'): void;
  (e: 'loadExample'): void;
  (e: 'clearAll'): void;
}>();

const LOCALES: { v: LocalePref; label: string }[] = [
  { v: 'auto', label: 'Auto' },
  { v: 'ja', label: '日本語' },
  { v: 'zh', label: '中文' },
];

const card = 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm';
const seg = 'flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl';
const segBtn = (on: boolean) =>
  'px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ' +
  (on
    ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm'
    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white');
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-2 items-start">
    <!-- データ管理 -->
    <section :class="card" class="p-4 sm:p-5 space-y-3 lg:row-span-2">
      <div class="flex items-center gap-2">
        <Database class="w-4 h-4 text-indigo-500" />
        <h2 class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('nav.data') }}</h2>
      </div>
      <p class="text-xs text-slate-500 dark:text-slate-400">
        {{ t('nav.summary', { n: eventCount, m: labCount }) }}
      </p>
      <p class="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/60 rounded-xl px-3 py-2">
        {{ t(demo ? 'misc.demoMode' : 'nav.storageHint') }}
      </p>

      <div class="divide-y divide-slate-100 dark:divide-slate-800">
        <button class="w-full flex items-center gap-3 py-3 text-left group" @click="emit('openImport')">
          <span class="w-9 h-9 rounded-xl bg-pink-50 dark:bg-pink-950/50 text-pink-600 dark:text-pink-300 flex items-center justify-center shrink-0"><Upload class="w-4 h-4" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-pink-600">{{ t('nav.import') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('nav.importHint') }}</span>
          </span>
        </button>
        <button class="w-full flex items-center gap-3 py-3 text-left group" @click="emit('openExport')">
          <span class="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0"><Download class="w-4 h-4" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-indigo-600">{{ t('nav.export') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('nav.exportHint') }}</span>
          </span>
        </button>
        <button class="w-full flex items-center gap-3 py-3 text-left group" @click="emit('loadExample')">
          <span class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"><Sparkles class="w-4 h-4" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-pink-600">{{ t('events.demo') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('nav.demoHint') }}</span>
          </span>
        </button>
      </div>

      <div class="rounded-xl border border-red-200 dark:border-red-900/60 p-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-start gap-2 min-w-0">
          <ShieldAlert class="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          <div>
            <div class="text-xs font-bold text-red-700 dark:text-red-400">{{ t('nav.danger') }}</div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('nav.clearHint') }}</div>
          </div>
        </div>
        <button
          class="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
          :disabled="eventCount === 0 && labCount === 0"
          @click="emit('clearAll')"
        >
          <Trash2 class="w-3.5 h-3.5" /> {{ t('nav.clear') }}
        </button>
      </div>
    </section>

    <!-- 表示 -->
    <section :class="card" class="p-4 sm:p-5 space-y-4">
      <h2 class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('nav.appearance') }}</h2>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Languages class="w-4 h-4 text-slate-400" /> {{ t('metrics.language') }}
        </span>
        <div :class="seg" role="radiogroup">
          <button
            v-for="l in LOCALES"
            :key="l.v"
            role="radio"
            :aria-checked="localePref === l.v"
            :class="segBtn(localePref === l.v)"
            @click="setLocalePref(l.v)"
          >{{ l.v === 'auto' ? t('nav.auto') : l.label }}</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <SunMoon class="w-4 h-4 text-slate-400" /> {{ t('nav.theme') }}
        </span>
        <div :class="seg" role="radiogroup">
          <button role="radio" :aria-checked="!darkMode" :class="segBtn(!darkMode)" @click="emit('setDark', false)">{{ t('nav.light') }}</button>
          <button role="radio" :aria-checked="darkMode" :class="segBtn(darkMode)" @click="emit('setDark', true)">{{ t('nav.dark') }}</button>
        </div>
      </div>
    </section>

    <!-- モデルについて -->
    <section :class="card" class="p-4 sm:p-5 space-y-2 text-xs text-slate-500 dark:text-slate-400">
      <div class="flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-slate-100">
        <Info class="w-4 h-4 text-pink-500" />
        <h2>{{ t('nav.about') }}</h2>
      </div>
      <p class="font-semibold text-slate-600 dark:text-slate-300">{{ t('metrics.sources') }}</p>
      <p class="leading-relaxed">
        {{ t('metrics.modelDetails') }}
      </p>
      <p class="leading-relaxed">{{ t('metrics.calibrationDetails') }}</p>
    </section>
  </div>
</template>
