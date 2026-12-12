<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { findPatchRemoval, normalizeRoute } from '../pk/pk_model';
import { createSimulator, type CalibrationSettings } from '../pk/factory';
import { DoseEvent, LabResult } from '../types';
import { t } from '../i18n';
import { formatTimeH, timeHToDate } from '../utils/formatters';
import { Activity, ShieldCheck, HeartPulse, Scale, Clock, Pill, TrendingUp, TrendingDown, Minus } from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
  labs: LabResult[];
  calibration: CalibrationSettings;
}>();

const nowMs = ref<number>(Date.now());
let timer: any = null;

onMounted(() => {
  timer = setInterval(() => {
    nowMs.value = Date.now();
  }, 30000); // refresh every 30s
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
});

const simulator = computed(() => createSimulator(props.events, props.labs, props.calibration));

const latestE2Event = computed(() => {
  const evs = simulator.value.events;
  const currentNowH = nowMs.value / (3600 * 1000);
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
  const evs = simulator.value.events;
  const currentNowH = nowMs.value / (3600 * 1000);
  let futureFallback: DoseEvent | null = null;
  for (let i = evs.length - 1; i >= 0; i--) {
    if (evs[i].ester === 'CPA') {
      if (evs[i].timeH <= currentNowH) return evs[i];
      if (!futureFallback) futureFallback = evs[i];
    }
  }
  return futureFallback;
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
  const currentNowH = nowMs.value / (3600 * 1000);
  const sim = simulator.value;
  const bd = sim.breakdownAt(currentNowH);
  const weight = sim.getWeight(currentNowH);
  const evs = sim.events;
  
  // Active patches count (consistent with PK findPatchRemoval, including untargeted/legacy removals and time)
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
    nowTimeStr: formatTimeH(currentNowH, 'HH:mm'),
  };
});

// Real-time rate of change dC/dt and forward trend/peak prediction
const currentDcdtInfo = computed(() => {
  const sim = simulator.value;
  if (sim.events.length === 0) {
    return {
      value: 0,
      text: '0.0',
      status: 'plateau',
      label: t('metrics.noDose'),
      peakPrediction: null as { hoursFromNow: number; timeFormatted: string; peakC: number } | null,
    };
  }

  const currentNowH = nowMs.value / (3600 * 1000);
  const dcdt = sim.dCdtAt(currentNowH);

  let peakPrediction: { hoursFromNow: number; timeFormatted: string; peakC: number } | null = null;
  // If currently rising, look ahead up to 72 hours for peak (Cmax)
  if (dcdt > 0.1) {
    const step = 0.05; // 3 min step
    const maxH = 72;
    let prevC = sim.concentrationAt(currentNowH);
    for (let offset = step; offset <= maxH; offset += step) {
      const t = currentNowH + offset;
      const c = sim.concentrationAt(t);
      if (c <= prevC) {
        const peakOffset = Math.max(step, offset - step);
        const peakT = currentNowH + peakOffset;
        peakPrediction = {
          hoursFromNow: peakOffset,
          timeFormatted: formatTimeH(peakT, 'HH:mm'),
          peakC: Math.max(prevC, c),
        };
        break;
      }
      prevC = c;
    }
  }

  let status: 'rapid-rise' | 'gentle-rise' | 'plateau' | 'gentle-fall' | 'rapid-fall' = 'plateau';
  let label = t('metrics.stable');
  if (dcdt >= 5.0) {
    status = 'rapid-rise';
    label = t('metrics.absorbing');
  } else if (dcdt > 0.1) {
    status = 'gentle-rise';
    label = t('metrics.rising');
  } else if (dcdt <= -5.0) {
    status = 'rapid-fall';
    label = t('metrics.dropping');
  } else if (dcdt < -0.1) {
    status = 'gentle-fall';
    label = t('metrics.elimination');
  } else {
    status = 'plateau';
    label = t('metrics.stable');
  }

  const sign = dcdt > 0 ? '+' : '';
  const text = `${sign}${dcdt.toFixed(1)}`;

  return {
    value: dcdt,
    text,
    status,
    label,
    peakPrediction,
  };
});
</script>

<template>
  <div class="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
    <!-- Card 1: E2 Status (NOW) -->
    <div class="bg-gradient-to-br from-pink-500/10 via-pink-500/5 to-transparent bg-white dark:bg-slate-900 border border-pink-200/60 dark:border-pink-900/40 rounded-2xl p-3 sm:p-4 shadow-sm relative overflow-hidden flex flex-col justify-between">
      <div class="flex items-center justify-between">
        <span class="text-[10px] sm:text-xs font-bold text-pink-600 dark:text-pink-400 uppercase tracking-wider truncate flex items-center gap-1">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse"></span>
          {{ t('metrics.e2') }}
        </span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300 flex-shrink-0">
          <HeartPulse class="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline justify-between gap-1 flex-wrap">
        <div class="flex items-baseline gap-1">
          <span class="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight">
            {{ currentStatus.e2.toFixed(1) }}
          </span>
          <span class="text-[10px] sm:text-xs font-bold text-pink-500">pg/mL</span>
        </div>

        <!-- Real-time dC/dt Indicator Badge -->
        <div
          v-if="events.length > 0"
          class="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold border shrink-0 transition-colors"
          :class="[
            currentDcdtInfo.value > 0.1
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
              : currentDcdtInfo.value < -0.1
              ? 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
              : 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
          ]"
          :title="t('metrics.rate', { v: currentDcdtInfo.text, label: currentDcdtInfo.label })"
        >
          <TrendingUp v-if="currentDcdtInfo.value > 0.1" class="w-3 h-3" />
          <TrendingDown v-else-if="currentDcdtInfo.value < -0.1" class="w-3 h-3" />
          <Minus v-else class="w-2.5 h-2.5" />
          <span>{{ currentDcdtInfo.text }}</span>
          <span class="text-[9px] font-normal opacity-75">/h</span>
        </div>
      </div>

      <div class="mt-1 flex flex-col gap-0.5 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
        <div class="flex items-center gap-1 truncate">
          <Clock class="w-3 h-3 flex-shrink-0 text-slate-400" />
          <span class="truncate">{{ currentStatus.e2DoseDiffText }}</span>
        </div>
        <div v-if="currentStatus.calibFactor !== null" class="flex items-center gap-1 text-[10px] font-medium text-rose-600 dark:text-rose-400 truncate">
          <span>{{ t('metrics.calibrated', { f: currentStatus.calibFactor.toFixed(2) }) }}</span>
        </div>
        <div v-if="currentDcdtInfo.peakPrediction" class="flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 truncate">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
          <span>{{ t('metrics.peak', { time: currentDcdtInfo.peakPrediction.timeFormatted, c: currentDcdtInfo.peakPrediction.peakC.toFixed(0) }) }}</span>
        </div>
      </div>
    </div>

    <!-- Card 2: CPA Status (NOW) -->
    <div class="bg-gradient-to-br from-indigo-500/10 via-indigo-500/5 to-transparent bg-white dark:bg-slate-900 border border-indigo-200/60 dark:border-indigo-900/40 rounded-2xl p-3 sm:p-4 shadow-sm relative overflow-hidden flex flex-col justify-between">
      <div class="flex items-center justify-between">
        <span class="text-[10px] sm:text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider truncate flex items-center gap-1">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></span>
          {{ t('metrics.cpa') }}
        </span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-300 flex-shrink-0">
          <ShieldCheck class="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight">
          {{ currentStatus.cpa.toFixed(1) }}
        </span>
        <span class="text-[10px] sm:text-xs font-bold text-indigo-500">ng/mL</span>
      </div>
      <div class="mt-1 flex items-center text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 gap-1 truncate">
        <Clock class="w-3 h-3 flex-shrink-0 text-slate-400" />
        <span class="truncate">{{ currentStatus.cpaDoseDiffText }}</span>
      </div>
    </div>

    <!-- Card 3: Weight & Vd -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-4 shadow-sm flex flex-col justify-between">
      <div class="flex items-center justify-between">
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">{{ t('metrics.weight') }}</span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 flex-shrink-0">
          <Scale class="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100">{{ currentStatus.weight }}</span>
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500">kg</span>
      </div>
      <div class="mt-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
        Vd ≈ {{ (currentStatus.weight * 2).toFixed(0) }} L (2.0 L/kg)
      </div>
    </div>

    <!-- Card 4: Event stats -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-4 shadow-sm flex flex-col justify-between">
      <div class="flex items-center justify-between">
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">{{ t('metrics.count') }}</span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 flex-shrink-0">
          <Pill class="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100">{{ events.length }}</span>
        <span class="text-[10px] sm:text-xs font-normal text-slate-500">{{ t('metrics.eventUnit') }}</span>
      </div>
      <div class="mt-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
        {{ t('metrics.activePatches') }} <span class="font-bold text-cyan-600 dark:text-cyan-400">{{ currentStatus.activePatches }}</span> {{ t('metrics.patchUnit') }}
      </div>
    </div>
  </div>
</template>
