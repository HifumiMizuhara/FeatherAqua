<script setup lang="ts">
import ChoiceGroup from './ChoiceGroup.vue';
import { ref, computed, watch } from 'vue';
import { FlaskRound, Plus, Trash2, ChevronDown, CalendarPlus } from 'lucide-vue-next';
import type { DoseEvent, LabResult } from '../types';
import { ROUTE_ALLOWED_ESTERS } from '../types/routes';
import { createSimulator, type CalibrationSettings } from '../pk/factory';
import { forecastExtrema } from '../pk/forecastExtrema';
import { makeEvent, entry, DEFAULT_PATCH_WEAR_HOURS } from '../data/doseEntry';
import { useNow } from '../composables/useNow';
import { useE2Unit } from '../composables/useUnit';
import { routeLabel } from '../utils/entryLabels';
import { formatTimeH } from '../utils/formatters';
import { t } from '../i18n';

export interface WhatIfPlanItem {
  id: string;
  route: string;
  ester: string;
  doseMG: number;
  releaseRateUGPerDay?: number;
  plannedWearHours?: number;
  intervalHours: number; // 0 = one-off
  count: number;
  offsetHours: number; // hours from now
  sublingualTier?: number;
  gelSite?: number;
}

const props = defineProps<{
  events: DoseEvent[];
  labs: LabResult[];
  calibration: CalibrationSettings;
  targetMinPg: number;
  targetMaxPg: number;
  forecastHours: number;
}>();

const emit = defineEmits<{
  (e: 'update:virtualEvents', events: DoseEvent[] | null): void;
  (e: 'applyPlanned', events: DoseEvent[]): void;
}>();

const nowMs = useNow();
const { unitLabel, scaleFactor, formatE2 } = useE2Unit();

const expanded = ref(false);
const active = ref(false);
const replaceFuture = ref(false);
const items = ref<WhatIfPlanItem[]>([]);

function onToggle(e: Event) {
  expanded.value = (e.target as HTMLDetailsElement).open;
}

function formatDeltaE2(diffPg: number): string {
  const scaled = diffPg * scaleFactor.value;
  const rounded = Math.round(scaled * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '±0';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}

function addItem() {
  expanded.value = true;
  active.value = true;
  items.value.push({
    id: `wi_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    route: 'sublingual',
    ester: 'EV',
    doseMG: 1,
    intervalHours: 12,
    count: 4,
    offsetHours: 0,
    sublingualTier: 2,
  });
}

function removeItem(id: string) {
  items.value = items.value.filter((x) => x.id !== id);
  if (items.value.length === 0) active.value = false;
}

function onRouteChange(item: WhatIfPlanItem, route: string) {
  item.route = route;
  item.ester = ROUTE_ALLOWED_ESTERS[route][0];
  if (route === 'patchApply') {
    item.doseMG = 0;
    item.releaseRateUGPerDay = 50;
    item.plannedWearHours = DEFAULT_PATCH_WEAR_HOURS;
    item.intervalHours = 48;
  } else {
    delete item.releaseRateUGPerDay;
    delete item.plannedWearHours;
    if (route === 'injection') { item.doseMG = 5; item.intervalHours = 120; item.count = 2; }
    else if (route === 'gel') { item.doseMG = 1.5; item.gelSite = 0; item.intervalHours = 24; }
    else if (route === 'sublingual') { item.doseMG = 1; item.sublingualTier = 2; item.intervalHours = 12; }
    else if (route === 'oral') { item.doseMG = 2; item.intervalHours = 24; }
    else item.doseMG = 0;
  }
}

const lastWeight = computed(() => {
  const nowH = nowMs.value / 3600000;
  const past = props.events.filter((e) => e.timeH <= nowH).sort((a, b) => b.timeH - a.timeH);
  return past[0]?.weightKG ?? props.events[props.events.length - 1]?.weightKG ?? 60;
});

function invalidItem(item: WhatIfPlanItem) {
  const lastHour = item.offsetHours + (item.intervalHours > 0 ? item.intervalHours * (item.count - 1) : 0)
    + (item.route === 'patchApply' ? item.plannedWearHours ?? 0 : 0);
  if (!Number.isFinite(new Date(nowMs.value + lastHour * 3600000).getTime())) return true;
  const amount = item.route === 'patchApply' ? item.releaseRateUGPerDay : item.doseMG;
  return !Number.isFinite(amount) || !amount || amount <= 0 ||
    !Number.isFinite(item.offsetHours) || item.offsetHours < 0 ||
    !Number.isFinite(item.intervalHours) || item.intervalHours < 0 ||
    (item.intervalHours > 0 && (!Number.isInteger(item.count) || item.count < 1 || item.count > 30)) ||
    (item.route === 'patchApply' && (!Number.isFinite(item.plannedWearHours) || !item.plannedWearHours || item.plannedWearHours < 1));
}

const generatedOnly = computed<DoseEvent[]>(() => {
  if (!active.value || items.value.length === 0 || items.value.some(invalidItem)) return [];
  const nowH = nowMs.value / 3600000;
  const out: DoseEvent[] = [];
  for (const item of items.value) {
    const n = item.intervalHours > 0 ? item.count : 1;
    const step = item.intervalHours;
    for (let i = 0; i < n; i++) {
      const tH = nowH + item.offsetHours + i * step;
      const extras: Record<string, any> = {};
      if (item.route === 'sublingual') extras.sublingualTier = item.sublingualTier ?? 2;
      if (item.route === 'gel') {
        extras.gelSite = item.gelSite ?? 0;
        extras.areaCm2 = item.gelSite === 2 ? 50 : 750;
      }
      if (item.route === 'patchApply') {
        extras.releaseRateUGPerDay = item.releaseRateUGPerDay ?? 50;
        extras.plannedWearHours = item.plannedWearHours ?? DEFAULT_PATCH_WEAR_HOURS;
      }
      const ev = makeEvent(entry(item.route, item.ester, item.route === 'patchApply' && extras.releaseRateUGPerDay ? 0 : Number(item.doseMG) || 0, extras), tH, lastWeight.value);
      out.push(ev);
      // Include removal even for a single application.
      if (item.route === 'patchApply') {
        const wearH = extras.plannedWearHours ?? DEFAULT_PATCH_WEAR_HOURS;
        const rem = makeEvent(entry('patchRemove', 'E2', 0, { patchRemovalFor: ev.extras?.patchInstanceId ?? ev.id }), tH + wearH, lastWeight.value);
        out.push(rem);
      }
    }
  }
  return out;
});

const combinedEvents = computed<DoseEvent[] | null>(() => {
  if (!active.value || generatedOnly.value.length === 0) return null;
  const nowH = nowMs.value / 3600000;
  const base = replaceFuture.value ? props.events.filter((e) => e.timeH <= nowH) : props.events;
  return [...base, ...generatedOnly.value].sort((a, b) => a.timeH - b.timeH);
});

watch(
  combinedEvents,
  (val) => { emit('update:virtualEvents', val); },
  { immediate: true }
);

function evalStats(events: DoseEvent[]) {
  const sim = createSimulator(events, props.labs, props.calibration);
  const nowH = nowMs.value / 3600000;
  const fH = Math.max(24, props.forecastHours);
  const steps = Math.min(480, Math.max(120, Math.round(fH * 4)));
  const dt = fH / steps;
  let sum = 0;
  let max = -Infinity;
  let inTarget = 0;
  let dropBelowH: number | null = null;
  const startC = sim.concentrationAt(nowH);
  for (let i = 0; i <= steps; i++) {
    const tH = nowH + i * dt;
    const c = sim.concentrationAt(tH);
    sum += c;
    if (c > max) max = c;
    if (c >= props.targetMinPg && c <= props.targetMaxPg) inTarget++;
    if (dropBelowH === null && startC >= props.targetMinPg && c < props.targetMinPg) {
      dropBelowH = tH;
    }
  }
  return {
    avg: sum / (steps + 1),
    ...forecastExtrema(events, nowH, nowH + fH, h => sim.concentrationAt(h), max),
    inTargetPct: Math.round((inTarget / (steps + 1)) * 100),
    dropBelowH,
  };
}

const comparison = computed(() => {
  if (!expanded.value) return null;
  const cur = evalStats(props.events);
  const wi = combinedEvents.value ? evalStats(combinedEvents.value) : null;
  return { cur, wi };
});

function applyAsPlanned() {
  if (generatedOnly.value.length === 0) return;
  emit('applyPlanned', generatedOnly.value);
  replaceFuture.value = false;
  items.value = [];
  active.value = false;
}
</script>

<template>
  <details
    :open="expanded"
    @toggle="onToggle"
    class="disclosure-card bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden"
  >
    <summary
      class="w-full flex items-center justify-between gap-2 px-3.5 sm:px-5 py-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-pink-500 rounded-2xl"
    >
      <span class="flex items-center gap-2 min-w-0">
        <span class="w-7 h-7 rounded-xl bg-violet-100 dark:bg-violet-950/60 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
          <FlaskRound class="w-4 h-4" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <span class="block text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('whatif.title') }}</span>
          <span class="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{{ t('whatif.subtitle') }}</span>
        </span>
      </span>
      <span class="flex items-center gap-2 shrink-0">
        <span v-if="active && items.length" class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-200">
          {{ t('whatif.activeBadge', { n: items.length }) }}
        </span>
        <ChevronDown class="disclosure-chevron w-4 h-4 text-slate-400" aria-hidden="true" />
      </span>
    </summary>

    <div class="px-3.5 sm:px-5 pb-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <div v-if="items.length > 0" class="flex flex-wrap items-center justify-between gap-2">
        <label class="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-8">
          <input type="checkbox" v-model="active" class="accent-violet-600 w-4 h-4 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500" />
          <span>{{ t('whatif.overlay') }}</span>
        </label>
        <label class="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer min-h-8">
          <input type="checkbox" v-model="replaceFuture" class="accent-violet-600 w-4 h-4 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500" />
          <span>{{ t('whatif.replaceFuture') }}</span>
        </label>
      </div>

      <div class="space-y-2">
        <div
          v-for="item in items"
          :key="item.id"
          class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-2"
        >
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end text-xs">
            <ChoiceGroup class="col-span-full" :model-value="item.route" :label="t('events.route')"
                :options="['sublingual', 'oral', 'gel', 'injection', 'patchApply']" :display="routeLabel"
                @update:model-value="onRouteChange(item, $event)" />
            <ChoiceGroup v-if="ROUTE_ALLOWED_ESTERS[item.route].length > 1" class="col-span-full"
              v-model="item.ester" :label="t('entry.drug')" :options="ROUTE_ALLOWED_ESTERS[item.route]" />
            <label v-if="item.route === 'patchApply'">
              <span class="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('entry.rate') }} (µg/day)</span>
              <input v-model.number="item.releaseRateUGPerDay" type="number" min="0" step="any" inputmode="decimal" class="w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" />
            </label>
            <label v-else>
              <span class="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('entry.amount') }} (mg)</span>
              <input v-model.number="item.doseMG" type="number" min="0" step="any" inputmode="decimal" class="w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" />
            </label>
            <label>
              <span class="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('whatif.startOffset') }}</span>
              <input min="0" v-model.number="item.offsetHours" type="number" step="any" inputmode="decimal" class="w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" />
            </label>
            <label>
              <span class="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('whatif.interval') }}</span>
              <input v-model.number="item.intervalHours" type="number" min="0" step="any" inputmode="decimal" class="w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" />
            </label>
            <div class="flex items-end gap-1">
              <label class="flex-1 min-w-0">
                <span class="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('whatif.count') }}</span>
                <input :value="item.intervalHours === 0 ? 1 : item.count" :disabled="item.intervalHours === 0"
                  @input="item.count = ($event.target as HTMLInputElement).valueAsNumber" type="number" min="1" max="30" inputmode="numeric" class="w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" />
              </label>
              <button
                type="button"
                @click="removeItem(item.id)"
                :aria-label="t('events.delete')"
                class="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
              >
                <Trash2 class="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <p v-if="invalidItem(item)" role="alert" class="text-xs text-rose-600 dark:text-rose-400">{{ t('whatif.invalid') }}</p>
          <div v-if="item.route === 'patchApply'" class="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>{{ t('patch.plannedLabel') }}</span>
            <input v-model.number="item.plannedWearHours" type="number" min="1" step="any" inputmode="decimal" class="w-20 min-h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" />
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          @click="addItem"
          class="inline-flex items-center gap-1 min-h-10 px-3 rounded-xl text-xs font-semibold border border-dashed border-violet-400 dark:border-violet-700 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-500"
        >
          <Plus class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('whatif.addDose') }}
        </button>
        <button
          v-if="generatedOnly.length > 0"
          type="button"
          @click="applyAsPlanned"
          class="inline-flex items-center gap-1 min-h-10 px-3 rounded-xl text-xs font-semibold bg-violet-600 hover:bg-violet-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
        >
          <CalendarPlus class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('whatif.applyPlanned', { n: generatedOnly.length }) }}
        </button>
      </div>

      <!-- Comparison summary -->
      <div v-if="comparison" class="grid gap-2 sm:grid-cols-2 text-xs">
        <div class="rounded-xl p-3 bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-1 tabular-nums">
          <div class="font-bold text-slate-700 dark:text-slate-200">{{ t('whatif.currentLabel') }}</div>
          <div class="text-slate-600 dark:text-slate-300">
            {{ t('whatif.avg') }} <b>{{ formatE2(comparison.cur.avg) }} {{ unitLabel }}</b> ·
            {{ t('whatif.peak') }} {{ formatE2(comparison.cur.peak, 0) }} /
            {{ t('whatif.trough') }} {{ comparison.cur.trough === null ? '—' : formatE2(comparison.cur.trough, 0) }}
          </div>
          <div class="text-slate-500 dark:text-slate-400">
            {{ t('whatif.inTarget', { pct: comparison.cur.inTargetPct }) }}
            <template v-if="comparison.cur.dropBelowH !== null">
              · {{ t('whatif.recommendedNext', { time: formatTimeH(comparison.cur.dropBelowH, 'MM-dd HH:mm') }) }}
            </template>
          </div>
        </div>
        <div v-if="comparison.wi" class="rounded-xl p-3 bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 space-y-1 tabular-nums">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-violet-700 dark:text-violet-300">{{ t('whatif.planLabel') }}</span>
            <span
              class="text-[10px] font-bold px-1.5 py-0.5 rounded-md"
              :class="comparison.wi.inTargetPct >= comparison.cur.inTargetPct
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'"
            >
              {{ formatDeltaE2(comparison.wi.avg - comparison.cur.avg) }} {{ unitLabel }}
              ({{ comparison.wi.inTargetPct - comparison.cur.inTargetPct >= 0 ? '+' : '' }}{{ comparison.wi.inTargetPct - comparison.cur.inTargetPct }}%)
            </span>
          </div>
          <div class="text-slate-800 dark:text-slate-100">
            {{ t('whatif.avg') }} <b>{{ formatE2(comparison.wi.avg) }} {{ unitLabel }}</b> ·
            {{ t('whatif.peak') }} {{ formatE2(comparison.wi.peak, 0) }} /
            {{ t('whatif.trough') }} {{ comparison.wi.trough === null ? '—' : formatE2(comparison.wi.trough, 0) }}
          </div>
          <div class="text-violet-700 dark:text-violet-300">
            {{ t('whatif.inTarget', { pct: comparison.wi.inTargetPct }) }}
            <template v-if="comparison.wi.dropBelowH !== null">
              · {{ t('whatif.recommendedNext', { time: formatTimeH(comparison.wi.dropBelowH, 'MM-dd HH:mm') }) }}
            </template>
          </div>
        </div>
      </div>
      <p v-if="comparison" class="text-xs text-slate-500 dark:text-slate-400">{{ t('whatif.extremaHint') }}</p>
    </div>
  </details>
</template>
