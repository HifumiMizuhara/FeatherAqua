<script setup lang="ts">
import { askConfirm } from '../composables/useConfirm';
import ChoiceGroup from './ChoiceGroup.vue';
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { CalendarClock, Check, Edit2, Plus, Trash2, X, Download } from 'lucide-vue-next';
import type { Routine, DoseEvent } from '../types';
import { ROUTE_ALLOWED_ESTERS } from '../types/routes';
import { DEFAULT_PATCH_WEAR_HOURS, entry, template, type Entry } from '../data/doseEntry';
import { exportScheduleIcs } from '../data/exporters';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { describe, routeLabel } from '../utils/entryLabels';
import { formatDateTimeLocalInput, parseDateTimeLocalInput, formatTimeH, timeHToDate } from '../utils/formatters';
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

const AMOUNTS: Record<string, number> = { sublingual: 1, oral: 2, gel: 1.5, injection: 5 };
const INTERVALS: Record<string, number> = { sublingual: 12, oral: 24, gel: 24, injection: 120, patchApply: 48 };

function newRow(route = 'sublingual', ester = ROUTE_ALLOWED_ESTERS[route].includes('EV') ? 'EV' : ROUTE_ALLOWED_ESTERS[route][0]): Entry {
  const extras = route === 'sublingual' ? { sublingualTier: 2 }
    : route === 'gel' ? { gelSite: 0, areaCm2: 750 }
    : route === 'patchApply' ? { releaseRateUGPerDay: 50, plannedWearHours: DEFAULT_PATCH_WEAR_HOURS }
    : {};
  return entry(route, ester, AMOUNTS[route] ?? 0, extras);
}

const editingId = ref<string | null>(null);
const formEl = ref<HTMLFormElement>();
const labelInput = ref<HTMLInputElement>();
const label = ref('');
const rows = ref<Entry[]>([newRow()]);
const intervalHours = ref<number>(12);
const startStr = ref(formatDateTimeLocalInput(new Date()));
const formKey = () => JSON.stringify([label.value, rows.value, intervalHours.value, startStr.value]);
let pristine = formKey();

function resetForm() {
  editingId.value = null;
  label.value = '';
  rows.value = [newRow()];
  intervalHours.value = 12;
  startStr.value = formatDateTimeLocalInput(new Date());
  pristine = formKey();
}

watch(
  () => props.isOpen,
  async (open) => {
    await nextTick();
    const el = dialog.value;
    if (!el) return;
    if (open) {
      // Never offer a stale default time.
      if (!editingId.value && formKey() === pristine) {
        startStr.value = formatDateTimeLocalInput(new Date());
        pristine = formKey();
      }
      if (!el.open) el.showModal();
      if (!teardown) teardown = useLightDismissFallback(el, requestClose);
    } else if (el.open) {
      el.close();
    }
  }
);

onUnmounted(() => teardown?.());

async function requestClose() {
  if (formKey() !== pristine && !await askConfirm({
    message: t('entry.discard'),
    confirmLabel: t('entry.discardOk'),
    destructive: true,
  })) return;
  resetForm();
  emit('close');
}

function onRouteChange(index: number, route: string) {
  rows.value[index] = newRow(route);
  if (rows.value.length === 1 && !editingId.value) intervalHours.value = INTERVALS[route];
}

function onEsterChange(row: Entry, ester: string) {
  row.ester = ester;
  if (ester === 'CPA') row.doseMG = 12.5;
}

async function startEdit(r: Routine) {
  if (formKey() !== pristine && !await askConfirm({
    message: t('entry.discard'),
    confirmLabel: t('entry.discardOk'),
    destructive: true,
  })) return;
  editingId.value = r.id;
  label.value = r.label;
  rows.value = r.entries.map((e) => template(e));
  intervalHours.value = r.intervalHours;
  startStr.value = formatDateTimeLocalInput(timeHToDate(r.startTimeH));
  pristine = formKey();
  await nextTick();
  formEl.value?.scrollIntoView({ block: 'start' });
  labelInput.value?.focus({ preventScroll: true });
}

function saveRoutine() {
  const interval = Number(intervalHours.value);
  const parsedStart = parseDateTimeLocalInput(startStr.value);
  if (!Number.isFinite(parsedStart) || !Number.isFinite(interval) || interval <= 0) return;
  const entries = rows.value.map((r) => template(r));
  const base = { label: label.value.trim(), entries, intervalHours: interval };
  const prev = props.routines.find((r) => r.id === editingId.value);
  if (prev) {
    // The input has minute precision, so keep the stored time unless it was changed.
    const sameStart = startStr.value === formatDateTimeLocalInput(timeHToDate(prev.startTimeH));
    const next: Routine = { ...prev, ...base, startTimeH: sameStart ? prev.startTimeH : parsedStart };
    // Occurrences before a schedule change were not missed under the new schedule.
    if (!sameStart || interval !== prev.intervalHours) next.skippedThroughH = Date.now() / 3600000;
    emit('update', props.routines.map((r) => (r.id === prev.id ? next : r)));
  } else {
    emit('update', [...props.routines, {
      id: `rt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      ...base,
      startTimeH: parsedStart,
      enabled: true,
    }]);
  }
  resetForm();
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
  if (editingId.value === id) resetForm();
  emit('update', props.routines.filter((r) => r.id !== id));
}

const INTERVAL_PRESETS = [12, 24, 48, 72, 84, 120, 168] as const;
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" closedby="closerequest" @cancel.self.prevent="requestClose" aria-labelledby="routine-modal-title" class="rt-dialog" @close="isOpen && emit('close')">
      <div class="rt-sheet">
        <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div class="flex items-center gap-2">
            <CalendarClock class="w-5 h-5 text-indigo-500" aria-hidden="true" />
            <h1 id="routine-modal-title" class="text-base font-bold">{{ t('routine.title') }}</h1>
          </div>
          <button type="button" @click="requestClose" :aria-label="t('misc.close')" class="w-10 h-10 grid place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div class="overflow-y-auto space-y-4 py-3 flex-1 min-h-0">
          <form ref="formEl" class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-2.5 text-xs" @submit.prevent="saveRoutine">
            <p v-if="editingId" role="status" class="font-semibold text-indigo-700 dark:text-indigo-300">{{ t('routine.editing') }}</p>
            <input ref="labelInput" v-model="label" type="text" autofocus :aria-label="t('routine.namePlaceholder')" :placeholder="t('routine.namePlaceholder')" class="w-full min-h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            <div
              v-for="(row, i) in rows"
              :key="i"
              class="grid grid-cols-1 sm:grid-cols-2 gap-2"
              :class="rows.length > 1 ? 'p-2.5 rounded-xl border border-slate-200 dark:border-slate-700' : ''"
            >
              <div v-if="rows.length > 1" class="col-span-full flex items-center justify-between gap-2 font-semibold text-slate-700 dark:text-slate-200">
                <span>{{ i + 1 }} · {{ describe(template(row)) }}</span>
                <button type="button" :aria-label="t('entry.remove')" @click="rows.splice(i, 1)" class="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500">
                  <Trash2 class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <ChoiceGroup class="col-span-full" :model-value="row.route" :label="t('events.route')"
                :options="['sublingual', 'oral', 'gel', 'injection', 'patchApply']" :display="routeLabel"
                @update:model-value="onRouteChange(i, $event)" />
              <ChoiceGroup v-if="ROUTE_ALLOWED_ESTERS[row.route].length > 1" class="col-span-full"
                :model-value="row.ester" :label="t('entry.drug')" :options="ROUTE_ALLOWED_ESTERS[row.route]"
                @update:model-value="onEsterChange(row, $event)" />
              <label v-if="row.extras.releaseRateUGPerDay !== undefined" class="min-w-0">
                <span class="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('entry.rate') }} (µg/day)</span>
                <input v-model.number="row.extras.releaseRateUGPerDay" type="number" min="1" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
              <label v-else :class="row.route === 'patchApply' ? 'min-w-0' : 'col-span-full'">
                <span class="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('entry.amount') }} (mg)</span>
                <input v-model.number="row.doseMG" type="number" min="0.01" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
              <label v-if="row.route === 'patchApply'" class="min-w-0">
                <span class="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-0.5">{{ t('patch.plannedLabel') }}</span>
                <input v-model.number="row.extras.plannedWearHours" type="number" min="1" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </label>
            </div>
            <button type="button" @click="rows.push(newRow('oral', 'CPA')); rows[rows.length - 1].doseMG = 12.5" class="w-full min-h-10 flex items-center justify-center gap-1 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
              <Plus class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('entry.extra') }}
            </button>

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

            <div class="flex gap-2">
              <button v-if="editingId" type="button" @click="resetForm" class="min-h-10 px-4 rounded-xl font-semibold border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
                {{ t('events.cancel') }}
              </button>
              <button type="submit" class="flex-1 min-h-10 flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
                <component :is="editingId ? Check : Plus" class="w-4 h-4" aria-hidden="true" /> {{ t(editingId ? 'entry.editSave' : 'routine.add') }}
              </button>
            </div>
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
                <button type="button" :aria-label="t('events.edit')" :title="t('events.edit')" @click="startEdit(r)" class="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
                  <Edit2 class="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" :aria-label="t('events.delete')" @click="deleteRoutine(r.id)" class="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500">
                  <Trash2 class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          <p v-else class="text-xs text-slate-400 text-center py-4">{{ t('routine.empty') }}</p>
        </div>

        <p class="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">{{ t('routine.icsHint') }}</p>
        <div class="pt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            :disabled="!routines.some((r) => r.enabled)"
            @click="exportScheduleIcs(routines, events)"
            class="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
          >
            <Download class="w-4 h-4" aria-hidden="true" /> {{ t('misc.icsExport') }}
          </button>
          <button type="button" @click="requestClose" class="min-h-10 px-4 rounded-xl text-xs font-semibold bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500">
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
