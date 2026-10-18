<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { PkSimulator } from '../pk/pk_model';
import { DoseEvent } from '../types';
import { formatTimeH, timeHToDate } from '../utils/formatters';
import { Activity, ShieldCheck, HeartPulse, Scale, Clock, Pill } from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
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

const simulator = computed(() => new PkSimulator(props.events));

const latestE2Event = computed(() => {
  const e2Events = props.events.filter(e => e.ester !== 'CPA');
  if (e2Events.length === 0) return null;
  return [...e2Events].sort((a, b) => b.timeH - a.timeH)[0];
});

const latestCpaEvent = computed(() => {
  const cpaEvents = props.events.filter(e => e.ester === 'CPA');
  if (cpaEvents.length === 0) return null;
  return [...cpaEvents].sort((a, b) => b.timeH - a.timeH)[0];
});

function formatDiffText(ev: DoseEvent | null, currentNowH: number, emptyText: string): string {
  if (!ev) return emptyText;
  const diffH = currentNowH - ev.timeH;
  if (diffH < 0) {
    return '最近记录为计划用药';
  } else if (diffH < 1) {
    const mins = Math.max(1, Math.round(diffH * 60));
    return `上次服药: ${mins}分钟前`;
  } else if (diffH < 24) {
    return `上次服药: ${diffH.toFixed(1)}小时前`;
  } else {
    const days = (diffH / 24).toFixed(1);
    return `上次服药: ${days}天前`;
  }
}

// Real-time "NOW" concentration status
const currentStatus = computed(() => {
  const currentNowH = nowMs.value / (3600 * 1000);
  const bd = simulator.value.breakdownAt(currentNowH);
  const weight = simulator.value.getWeight(currentNowH);
  
  // Active patches count
  const patchesApplied = props.events.filter(e => e.route === 'patchApply');
  const patchesRemoved = new Set(
    props.events
      .filter(e => e.route === 'patchRemove' && e.extras?.patchRemovalFor)
      .map(e => e.extras!.patchRemovalFor)
  );
  const activePatchesCount = patchesApplied.filter(p => !patchesRemoved.has(p.id)).length;

  return {
    e2: bd.total_pg_ml,
    cpa: bd.cpa_ng_ml,
    weight,
    activePatches: activePatchesCount,
    e2DoseDiffText: formatDiffText(latestE2Event.value, currentNowH, '暂无雌激素用药'),
    cpaDoseDiffText: formatDiffText(latestCpaEvent.value, currentNowH, '未录入CPA记录'),
    nowTimeStr: formatTimeH(currentNowH, 'HH:mm'),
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
          此刻 E2 浓度
        </span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300 flex-shrink-0">
          <HeartPulse class="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight">
          {{ currentStatus.e2.toFixed(1) }}
        </span>
        <span class="text-[10px] sm:text-xs font-bold text-pink-500">pg/mL</span>
      </div>
      <div class="mt-1 flex items-center text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 gap-1 truncate">
        <Clock class="w-3 h-3 flex-shrink-0 text-slate-400" />
        <span class="truncate">{{ currentStatus.e2DoseDiffText }}</span>
      </div>
    </div>

    <!-- Card 2: CPA Status (NOW) -->
    <div class="bg-gradient-to-br from-indigo-500/10 via-indigo-500/5 to-transparent bg-white dark:bg-slate-900 border border-indigo-200/60 dark:border-indigo-900/40 rounded-2xl p-3 sm:p-4 shadow-sm relative overflow-hidden flex flex-col justify-between">
      <div class="flex items-center justify-between">
        <span class="text-[10px] sm:text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider truncate flex items-center gap-1">
          <span class="inline-block w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></span>
          此刻 CPA 浓度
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
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">当前记录体重</span>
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
        <span class="text-[10px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">用药事件统计</span>
        <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 flex-shrink-0">
          <Pill class="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
      </div>
      <div class="mt-1.5 sm:mt-2 flex items-baseline gap-1">
        <span class="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100">{{ events.length }}</span>
        <span class="text-[10px] sm:text-xs font-normal text-slate-500">条</span>
      </div>
      <div class="mt-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
        佩戴中贴片: <span class="font-bold text-cyan-600 dark:text-cyan-400">{{ currentStatus.activePatches }}</span> 张
      </div>
    </div>
  </div>
</template>
