<script setup lang="ts">
import { askConfirm } from '../composables/useConfirm';
import ChoiceGroup from './ChoiceGroup.vue';
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { CalendarClock, Plus, Trash2, X, Download } from 'lucide-vue-next';
import type { Routine, DoseEvent } from '../types';
import { ROUTE_ALLOWED_ESTERS } from '../types/routes';
import { DEFAULT_PATCH_WEAR_HOURS, entry, template } from '../data/doseEntry';
import { exportScheduleIcs } from '../data/exporters';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { describe, routeLabel } from '../utils/entryLabels';
import { formatDateTimeLocalInput, parseDateTimeLocalInput, formatTimeH } from '../utils/formatters';
import { t } from '../i18n';

const props = defineProps<{
  isOpen: boolean;
  routines: Routine[];
  events: DoseEvent[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'update', routines: Routine[]): void;
}>();

const dialog = ref<HTMLDialogElement>();
let teardown: (() => void) | null = null;

const label = ref('');
const route = ref('sublingual');
const ester = ref('EV');
const doseMG = ref<number>(1);
const releaseRate = ref<number>(50);
const plannedWearHours = ref<number>(DEFAULT_PATCH_WEAR_HOURS);
const intervalHours = ref<number>(12);
const startStr = ref(formatDateTimeLocalInput(new Date()));
const formKey = () => JSON.stringify([label.value, route.value, ester.value, doseMG.value, releaseRate.value, plannedWearHours.value, intervalHours.value, startStr.value]);
let pristine = formKey();

watch(
  () => props.isOpen,
  async (open) => {
    await nextTick();
    const el = dialog.value;
    if (!el) return;
    if (open) {
      // Keep an unfinished form, but never offer a stale default time.
      if (formKey() === pristine) {
        startStr.value = formatDateTimeLocalInput(new Date());
        pristine = formKey();
      }
      if (!el.open) el.showModal();
      if (!teardown) teardown = useLightDismissFallback(el);
    } else if (el.open) {
      el.close();
    }
  }
);

onUnmounted(() => teardown?.());

function onRouteChange(r: string) {
  route.value = r;
  ester.value = ROUTE_ALLOWED_ESTERS[r][0];
  if (r === 'patchApply') { intervalHours.value = 48; plannedWearHours.value = DEFAULT_PATCH_WEAR_HOURS; }
  else if (r === 'injection') { doseMG.value = 5; intervalHours.value = 120; }
  else if (r === 'gel') { doseMG.value = 1.5; intervalHours.value = 24; }
  else if (r === 'oral') { doseMG.value = 2; intervalHours.value = 24; }
  else { doseMG.value = 1; intervalHours.value = 12; }
}

function addRoutine() {
  const startTimeH = parseDateTimeLocalInput(startStr.value);
  if (!Number.isFinite(startTimeH) || !Number.isFinite(intervalHours.value) || intervalHours.value <= 0) return;
  const extras: Record<string, any> = {};
  if (route.value === 'sublingual') extras.sublingualTier = 2;
  if (route.value === 'gel') { extras.gelSite = 0; extras.areaCm2 = 750; }
  if (route.value === 'patchApply') {
    extras.releaseRateUGPerDay = Math.max(1, Number(releaseRate.value) || 50);
    extras.plannedWearHours = Math.max(1, Number(plannedWearHours.value) || DEFAULT_PATCH_WEAR_HOURS);
  }
  const e = template(entry(route.value, ester.value, route.value === 'patchApply' ? 0 : Math.max(0.01, Number(doseMG.value) || 1), extras));
  const item: Routine = {
    id: `rt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    label: label.value.trim(),
    entries: [e],
    intervalHours: Number(intervalHours.value),
    startTimeH,
    enabled: true,
  };
  emit('update', [...props.routines, item]);
  label.value = '';
  pristine = formKey();
}

function toggleRoutine(id: string) {
  emit('update', props.routines.map((r) => {
    if (r.id !== id) return r;
    // Occurrences that passed while paused were not missed.
    return r.enabled ? { ...r, enabled: false } : { ...r, enabled: true, skippedThroughH: Date.now() / 3600000 };
  }));
}

async function deleteRoutine(id: string) {
  if (!await askConfirm({
    message: t('routine.confirmDelete'),
    confirmLabel: t('events.delete'),
    destructive: true,
  })) return;
  emit('update', props.routines.filter((r) => r.id !== id));
}

const INTERVAL_PRESETS = [12, 24, 48, 72, 84, 120, 168] as const;
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" closedby="any" aria-labelledby="routine-modal-title" class="rt-dialog" @close="isOpen && emit('close')">
      <div class="rt-sheet">
        <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div class="flex items-center gap-2">
            <CalendarClock class="w-5 h-5 text-indigo-500" aria-hidden="true" />
            <h1 id="routine-modal-title" class="text-base font-bold">{{ t('routine.title') }}</h1>
          </div>
          <button type="button" @click="emit('close')" :aria-label="t('misc.close')" class="w-10 h-10 grid place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div class="overflow-y-auto space-y-4 py-3 flex-1 min-h-0">
          <form class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-2.5 text-xs" @submit.prevent="addRoutine">
            <input v-model="label" type="text" autofocus :aria-label="t('routine.namePlaceholder')" :placeholder="t('routine.namePlaceholder')" class="w-full min-h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <ChoiceGroup class="col-span-full" :model-value="route" :label="t('events.route')"
                :options="['sublingual', 'oral', 'gel', 'injection', 'patchApply']" :display="routeLabel"
                @update:model-value="onRouteChange($event)" />
              <ChoiceGroup v-if="ROUTE_ALLOWED_ESTERS[route].length > 1" class="col-span-full"
                v-model="ester" :label="t('entry.drug')" :options="ROUTE_ALLOWED_ESTERS[route]" />
              <label v-if="route === 'patchApply'" class="min-w-0">
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('entry.rate') }} (µg/day)</span>
                <input v-model.number="releaseRate" type="number" min="1" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
              <label v-if="route === 'patchApply'" class="min-w-0">
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('patch.plannedLabel') }}</span>
                <input v-model.number="plannedWearHours" type="number" min="1" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
              <label v-else class="col-span-full">
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('entry.amount') }} (mg)</span>
                <input v-model.number="doseMG" type="number" min="0.01" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
            </div>

            <div class="grid sm:grid-cols-2 gap-2">
              <label>
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('routine.intervalLabel') }}</span>
                <input v-model.number="intervalHours" type="number" min="1" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
              <div class="col-span-full flex flex-wrap gap-1 sm:order-last">
                <button
                  v-for="h in INTERVAL_PRESETS.filter(h => h !== intervalHours)"
                  :key="h"
                  type="button"
                  @click="intervalHours = h"
                  class="px-2.5 min-h-8 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
                >{{ t('routine.hours', { h }) }}</button>
              </div>
              <label>
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('routine.startLabel') }}</span>
                <input v-model="startStr" type="datetime-local" required class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
            </div>

            <button type="submit" class="w-full min-h-10 flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
              <Plus class="w-4 h-4" aria-hidden="true" /> {{ t('routine.add') }}
            </button>
          </form>

          <div v-if="routines.length" class="space-y-2">
            <div v-for="r in routines" :key="r.id" class="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <div class="min-w-0">
                <div class="font-bold text-slate-800 dark:text-slate-100 truncate transition-opacity" :class="{ 'opacity-50': !r.enabled }">
                  {{ r.label || r.entries.map(describe).join(' + ') }}
                </div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {{ r.entries.map(describe).join(' + ') }} · {{ t('routine.everyHours', { h: r.intervalHours }) }} · {{ formatTimeH(r.startTimeH, 'MM-dd HH:mm') }}
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <label class="relative inline-flex items-center justify-center min-h-10 px-1 cursor-pointer">
                  <input
                    type="checkbox"
                    role="switch"
                    switch
                    :checked="r.enabled"
                    :aria-label="r.label || r.entries.map(describe).join(' + ')"
                    @change="toggleRoutine(r.id)"
                    class="sr-only peer"
                  />
                  <span class="w-9 h-5 bg-slate-200 rounded-full dark:bg-slate-700 peer-checked:bg-indigo-600 transition-colors after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[6px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-500"></span>
                </label>
                <button type="button" :aria-label="t('events.delete')" @click="deleteRoutine(r.id)" class="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500">
                  <Trash2 class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          <p v-else class="text-xs text-slate-400 text-center py-4">{{ t('routine.empty') }}</p>
        </div>

        <div class="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            :disabled="!routines.some((r) => r.enabled)"
            @click="exportScheduleIcs(routines, events)"
            class="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
          >
            <Download class="w-4 h-4" aria-hidden="true" /> {{ t('misc.icsExport') }}
          </button>
          <button type="button" @click="emit('close')" class="min-h-10 px-4 rounded-xl text-xs font-semibold bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500">
            {{ t('nav.done') }}
          </button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.rt-dialog {
  @apply bg-transparent text-slate-900 dark:text-slate-100 p-0 w-[min(calc(100vw-1rem),34rem)] max-h-[92dvh] m-auto;
}
.rt-sheet {
  @apply bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-5 flex flex-col max-h-[90dvh] overflow-hidden;
}
</style>
