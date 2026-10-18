<script setup lang="ts">
import { computed } from 'vue';
import { PkSimulator } from '../pk/pk_model';
import { DoseEvent } from '../types';
import { formatTimeH, timeHToDate } from '../utils/formatters';
import { Activity, ShieldCheck, HeartPulse, Scale, Clock, Pill } from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
}>();

const simulator = computed(() => new PkSimulator(props.events));

const latestEvent = computed(() => {
  if (props.events.length === 0) return null;
  const sorted = [...props.events].sort((a, b) => b.timeH - a.timeH);
  return sorted[0];
});

// Calculate current time or last recorded time
const referenceTimeH = computed(() => {
  if (!latestEvent.value) return Date.now() / 3600000;
  // Use last event time as current clinical status anchor
  return latestEvent.value.timeH;
});

const currentStatus = computed(() => {
  const tH = referenceTimeH.value;
  const bd = simulator.value.breakdownAt(tH);
  const weight = simulator.value.getWeight(tH);
  
  // Find active patches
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
    lastTimeStr: latestEvent.value ? formatTimeH(latestEvent.value.timeH) : '无记录',
  };
});
</script>

<template>
  <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
    <!-- Card 1: E2 Status -->
    <div class="bg-gradient-to-br from-pink-500/10 via-pink-500/5 to-transparent bg-white dark:bg-slate-900 border border-pink-200/60 dark:border-pink-900/40 rounded-2xl p-4 shadow-sm relative overflow-hidden">
      <div class="flex items-center justify-between">
        <span class="text-xs font-semibold text-pink-600 dark:text-pink-400 uppercase tracking-wider">雌二醇 (E2) 浓度</span>
        <div class="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300">
          <HeartPulse class="w-4 h-4" />
        </div>
      </div>
      <div class="mt-2 flex items-baseline gap-1.5">
        <span class="text-2xl font-black text-slate-800 dark:text-slate-100">{{ currentStatus.e2.toFixed(1) }}</span>
        <span class="text-xs font-semibold text-pink-500">pg/mL</span>
      </div>
      <div class="mt-1 flex items-center text-[11px] text-slate-500 dark:text-slate-400 gap-1">
        <Clock class="w-3 h-3" />
        <span>锚点: {{ currentStatus.lastTimeStr }}</span>
      </div>
    </div>

    <!-- Card 2: CPA Status -->
    <div class="bg-gradient-to-br from-indigo-500/10 via-indigo-500/5 to-transparent bg-white dark:bg-slate-900 border border-indigo-200/60 dark:border-indigo-900/40 rounded-2xl p-4 shadow-sm relative overflow-hidden">
      <div class="flex items-center justify-between">
        <span class="text-xs font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">抗雄 (CPA) 浓度</span>
        <div class="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-300">
          <ShieldCheck class="w-4 h-4" />
        </div>
      </div>
      <div class="mt-2 flex items-baseline gap-1.5">
        <span class="text-2xl font-black text-slate-800 dark:text-slate-100">{{ currentStatus.cpa.toFixed(1) }}</span>
        <span class="text-xs font-semibold text-indigo-500">ng/mL</span>
      </div>
      <div class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
        38小时清除半衰期模型
      </div>
    </div>

    <!-- Card 3: Weight & Vd -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
      <div class="flex items-center justify-between">
        <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">当前体重 & 分布容积</span>
        <div class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
          <Scale class="w-4 h-4" />
        </div>
      </div>
      <div class="mt-2 flex items-baseline gap-1.5">
        <span class="text-2xl font-black text-slate-800 dark:text-slate-100">{{ currentStatus.weight }}</span>
        <span class="text-xs font-semibold text-slate-500">kg</span>
      </div>
      <div class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
        Vd(E2) = {{ (currentStatus.weight * 2).toFixed(0) }} L (2.0 L/kg)
      </div>
    </div>

    <!-- Card 4: Event stats -->
    <div class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
      <div class="flex items-center justify-between">
        <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">记录事件统计</span>
        <div class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
          <Pill class="w-4 h-4" />
        </div>
      </div>
      <div class="mt-2 flex items-baseline gap-1.5">
        <span class="text-2xl font-black text-slate-800 dark:text-slate-100">{{ events.length }}</span>
        <span class="text-xs font-normal text-slate-500">条事件</span>
      </div>
      <div class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
        佩戴中贴剂: <span class="font-bold text-cyan-600 dark:text-cyan-400">{{ currentStatus.activePatches }}</span> 张
      </div>
    </div>
  </div>
</template>
