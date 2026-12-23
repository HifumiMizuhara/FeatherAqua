<script setup lang="ts">
import { computed } from 'vue';
import { findPatchRemoval, normalizeRoute } from '../pk/pk_model';
import type { PkSimulator } from '../pk/pk_model';
import { DoseEvent } from '../types';
import { useNow } from '../composables/useNow';
import { useE2Unit } from '../composables/useUnit';
import { t } from '../i18n';
import { formatTimeH } from '../utils/formatters';
import { ShieldCheck, HeartPulse, Scale, Clock, Pill, TrendingUp, TrendingDown, Minus } from 'lucide-vue-next';

const props = defineProps<{
  simulator: PkSimulator;
}>();

const emit = defineEmits<{
  (e: 'openLabs'): void;
  (e: 'openPatches'): void;
}>();

const nowMs = useNow();
const { unitLabel, scaleFactor, formatE2 } = useE2Unit();

const hasEvents = computed(() => props.simulator.events.length > 0);
const hasCpaEvents = computed(() => props.simulator.events.some((e) => e.ester === 'CPA'));

const latestE2Event = computed(() => {
  const evs = props.simulator.events;
  const currentNowH = nowMs.value / 3600000;
  let futureFallback: DoseEvent | null = null;
  for (let i = evs.length - 1; i >= 0; i--) {
    if (evs[i].ester !== 'CPA' && normalizeRoute(evs[i].route) !== 'patchRemove') {
      if (evs[i].timeH <= currentNowH) return evs[i];
      if (!futureFallback) futureFallback = evs[i];
    }
  }
  return futureFallback;
});

const latestCpaEvent = computed(() => {
  const evs = props.simulator.events;
  const currentNowH = nowMs.value / 3600000;
  let futureFallback: DoseEvent | null = null;
  for (let i = evs.length - 1; i >= 0; i--) {
    if (evs[i].ester === 'CPA') {
      if (evs[i].timeH <= currentNowH) return evs[i];
      if (!futureFallback) futureFallback = evs[i];
    }
  }
  return futureFallback;
});

const isArchived = computed(() => {
  const evs = props.simulator.events;
  if (evs.length === 0) return false;
  const lastH = evs[evs.length - 1].timeH;
  return nowMs.value / 3600000 - lastH >= 24 * 120;
});

function formatDiffText(ev: DoseEvent | null, currentNowH: number, emptyText: string): string {
  if (!ev) return emptyText;
  const diffH = currentNowH - ev.timeH;
  if (diffH < 0) {
    return t('metrics.planned');
  } else if (diffH < 1) {
    const mins = Math.max(1, Math.round(diffH * 60));
    return t('metrics.minutesAgo', { n: mins });
  } else if (diffH < 24) {
    return t('metrics.hoursAgo', { n: diffH.toFixed(1) });
  } else {
    const days = (diffH / 24).toFixed(1);
    return t('metrics.daysAgo', { n: days });
  }
}

// Real-time "NOW" concentration status
const currentStatus = computed(() => {
  const currentNowH = nowMs.value / 3600000;
  const sim = props.simulator;
  const bd = sim.breakdownAt(currentNowH);
  const weight = sim.getWeight(currentNowH);
  const evs = sim.events;

  const patchesApplied = evs.filter(e => normalizeRoute(e.route) === 'patchApply' && e.timeH <= currentNowH);
  const activePatchesCount = patchesApplied.filter(p => {
    const removal = findPatchRemoval(p, evs);
    return !removal || removal.timeH > currentNowH;
  }).length;

  return {
    e2: bd.total_pg_ml,
    calibFactor: sim.getCalibration() && sim.getCalibration()!.activeCount > 0 ? sim.calibrationFactorAt(currentNowH) : null,
    cpa: bd.cpa_ng_ml,
    weight,
    activePatches: activePatchesCount,
    e2DoseDiffText: formatDiffText(latestE2Event.value, currentNowH, t('metrics.noEstrogen')),
    cpaDoseDiffText: formatDiffText(latestCpaEvent.value, currentNowH, t('metrics.noCpa')),
  };
});

// Real-time rate of change dC/dt and forward trend/peak prediction
const currentDcdtInfo = computed(() => {
  const sim = props.simulator;
  if (sim.events.length === 0) {
    return {
      value: 0,
      text: '0.0',
      label: t('metrics.noDose'),
      peakPrediction: null as { timeFormatted: string; peakC: number } | null,
    };
  }

  const currentNowH = nowMs.value / 3600000;
  const dcdt = sim.dCdtAt(currentNowH);

  let peakPrediction: { timeFormatted: string; peakC: number } | null = null;
  if (dcdt > 0.1) {
    const step = 0.05;
    const maxH = 72;
    let prevC = sim.concentrationAt(currentNowH);
    for (let offset = step; offset <= maxH; offset += step) {
      const tVal = currentNowH + offset;
      const c = sim.concentrationAt(tVal);
      if (c <= prevC) {
        const peakOffset = Math.max(step, offset - step);
        peakPrediction = {
          timeFormatted: formatTimeH(currentNowH + peakOffset, 'HH:mm'),
          peakC: Math.max(prevC, c),
        };
        break;
      }
      prevC = c;
    }
  }

  let label = t('metrics.stable');
  if (dcdt >= 5.0) label = t('metrics.absorbing');
  else if (dcdt > 0.1) label = t('metrics.rising');
  else if (dcdt <= -5.0) label = t('metrics.dropping');
  else if (dcdt < -0.1) label = t('metrics.elimination');

  const scaledDcdt = dcdt * scaleFactor.value;
  const sign = scaledDcdt > 0 ? '+' : '';
  return { value: dcdt, text: `${sign}${scaledDcdt.toFixed(1)}`, label, peakPrediction };
});
</script>

<template>
  <div class="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
    <!-- Card 1: E2 Status (NOW) -->
    <div class="bg-gradient-to-br from-pink-500/10 via-pink-500/5 to-transparent bg-white dark:bg-slate-900 border border-pink-200/60 dark:border-pink-900/40 rounded-2xl p-3 sm:p-4 shadow-sm relative overflow-hidden flex flex-col justify-between">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[10px] sm:text-xs font-bold text-pink-600 dark:text-pink-400 uppercase tracking-wider truncate flex items-center gap-1.5">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" aria-hidden="true"></span>
          {{ t('metrics.e2') }}
        </span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300 flex-shrink-0">
          <HeartPulse class="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline justify-between gap-1 flex-wrap">
        <div class="flex items-baseline gap-1">
          <span class="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight tabular-nums">
            {{ hasEvents ? formatE2(currentStatus.e2) : '—' }}
          </span>
          <span v-if="hasEvents" class="text-[10px] sm:text-xs font-bold text-pink-500">{{ unitLabel }}</span>
        </div>

        <div
          v-if="hasEvents"
          class="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold border shrink-0 transition-colors tabular-nums"
          :class="[
            currentDcdtInfo.value > 0.1
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
              : currentDcdtInfo.value < -0.1
              ? 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
              : 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
          ]"
          :title="t('metrics.rate', { v: currentDcdtInfo.text, label: currentDcdtInfo.label, unit: unitLabel })"
        >
          <TrendingUp v-if="currentDcdtInfo.value > 0.1" class="w-3 h-3" aria-hidden="true" />
          <TrendingDown v-else-if="currentDcdtInfo.value < -0.1" class="w-3 h-3" aria-hidden="true" />
          <Minus v-else class="w-2.5 h-2.5" aria-hidden="true" />
          <span>{{ currentDcdtInfo.text }}</span>
          <span class="text-[9px] font-normal opacity-75">/h</span>
        </div>
      </div>

      <div class="mt-1 flex flex-col gap-0.5 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
        <div class="flex items-center gap-1 truncate">
          <Clock class="w-3 h-3 flex-shrink-0 text-slate-400" aria-hidden="true" />
          <span class="truncate">{{ currentStatus.e2DoseDiffText }}</span>
        </div>
        <div v-if="isArchived" class="text-[10px] text-amber-700 dark:text-amber-400 truncate">
          {{ t('metrics.archivedNote') }}
        </div>
        <button
          v-if="currentStatus.calibFactor !== null"
          type="button"
          @click="emit('openLabs')"
          class="flex items-center gap-1 text-[10px] font-medium text-rose-600 dark:text-rose-400 hover:underline text-left truncate rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          <span>{{ t('metrics.calibrated', { f: currentStatus.calibFactor.toFixed(2) }) }}</span>
        </button>
        <div v-if="currentDcdtInfo.peakPrediction" class="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true"></span>
          <span>{{ t('metrics.peak', { time: currentDcdtInfo.peakPrediction.timeFormatted, c: formatE2(currentDcdtInfo.peakPrediction.peakC, 0) }) }}</span>
        </div>
      </div>
    </div>

    <!-- Card 2: CPA Status (NOW) -->
    <div class="bg-gradient-to-br from-indigo-500/10 via-indigo-500/5 to-transparent bg-white dark:bg-slate-900 border border-indigo-200/60 dark:border-indigo-900/40 rounded-2xl p-3 sm:p-4 shadow-sm relative overflow-hidden flex flex-col justify-between">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[10px] sm:text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider truncate flex items-center gap-1.5">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" aria-hidden="true"></span>
          {{ t('metrics.cpa') }}
        </span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-300 flex-shrink-0">
          <ShieldCheck class="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight tabular-nums">
          {{ hasCpaEvents ? currentStatus.cpa.toFixed(1) : '—' }}
        </span>
        <span v-if="hasCpaEvents" class="text-[10px] sm:text-xs font-bold text-indigo-500">ng/mL</span>
      </div>
      <div class="mt-1 flex items-center text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 gap-1 truncate">
        <Clock class="w-3 h-3 flex-shrink-0 text-slate-400" aria-hidden="true" />
        <span class="truncate">{{ currentStatus.cpaDoseDiffText }}</span>
      </div>
    </div>

    <!-- Card 3: Weight & Vd -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-4 shadow-sm flex flex-col justify-between">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">{{ t('metrics.weight') }}</span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 flex-shrink-0">
          <Scale class="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100 tabular-nums">{{ hasEvents ? currentStatus.weight : '—' }}</span>
        <span v-if="hasEvents" class="text-[10px] sm:text-xs font-semibold text-slate-500">kg</span>
      </div>
      <div class="mt-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
        {{ hasEvents ? t('metrics.vdNote', { vd: (currentStatus.weight * 2).toFixed(0) }) : t('metrics.noDose') }}
      </div>
    </div>

    <!-- Card 4: Event stats -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-4 shadow-sm flex flex-col justify-between">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">{{ t('metrics.count') }}</span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 flex-shrink-0">
          <Pill class="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100 tabular-nums">{{ simulator.events.length }}</span>
        <span class="text-[10px] sm:text-xs font-normal text-slate-500">{{ t('metrics.eventUnit') }}</span>
      </div>
      <div class="mt-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
        <button
          v-if="currentStatus.activePatches > 0"
          type="button"
          @click="emit('openPatches')"
          class="hover:underline rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          {{ t('metrics.activePatches') }} <span class="font-bold text-cyan-600 dark:text-cyan-400">{{ currentStatus.activePatches }}</span> {{ t('metrics.patchUnit') }}
        </button>
        <span v-else>
          {{ t('metrics.activePatches') }} <span class="font-bold text-slate-600 dark:text-slate-300">0</span> {{ t('metrics.patchUnit') }}
        </span>
      </div>
    </div>
  </div>
</template>
