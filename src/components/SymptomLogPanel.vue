<script setup lang="ts">
import { ref, computed, nextTick, onActivated, watch } from 'vue';
import { Check, Edit2, Plus, Trash2, ChevronDown, X } from 'lucide-vue-next';
import type { SymptomLog } from '../types';
import type { PkSimulator } from '../pk/pk_model';
import { useE2Unit } from '../composables/useUnit';
import { askConfirm } from '../composables/useConfirm';
import { formatDateTimeLocalInput, parseDateTimeLocalInput, formatTimeH, timeHToDate } from '../utils/formatters';
import { t, type MessageKey } from '../i18n';

const props = defineProps<{
  logs: SymptomLog[];
  simulator: PkSimulator;
}>();

const emit = defineEmits<{
  (e: 'add', log: SymptomLog): void;
  (e: 'update', log: SymptomLog): void;
  (e: 'delete', id: string): void;
}>();

const { unitLabel, formatE2 } = useE2Unit();
const expanded = ref(false);
const showForm = ref(props.logs.length === 0);
const dateStr = ref(formatDateTimeLocalInput(new Date()));
const mood = ref<number>(3);
const selectedTags = ref<string[]>([]);
const note = ref('');

// The panel stays alive across tabs: keep a draft, but refresh the default time of an untouched form.
let defaultDate = dateStr.value;
const editingId = ref<string | null>(null);
const formEl = ref<HTMLFormElement>();
const formKey = () => JSON.stringify([dateStr.value, mood.value, selectedTags.value, note.value]);
let editSnapshot = '';

function resetForm() {
  editingId.value = null;
  mood.value = 3;
  selectedTags.value = [];
  note.value = '';
  dateStr.value = defaultDate = formatDateTimeLocalInput(new Date());
}

const hasDraft = () => editingId.value
  ? formKey() !== editSnapshot
  : dateStr.value !== defaultDate || mood.value !== 3 || selectedTags.value.length > 0 || Boolean(note.value.trim());

async function startEdit(log: SymptomLog) {
  if (hasDraft() && !await askConfirm({
    message: t('entry.discard'),
    confirmLabel: t('entry.discardOk'),
    destructive: true,
  })) return;
  editingId.value = log.id;
  dateStr.value = formatDateTimeLocalInput(timeHToDate(log.timeH));
  mood.value = log.mood;
  selectedTags.value = [...log.tags];
  note.value = log.note ?? '';
  editSnapshot = formKey();
  showForm.value = true;
  await nextTick();
  formEl.value?.scrollIntoView({ block: 'center' });
  formEl.value?.querySelector('input')?.focus({ preventScroll: true });
}

function cancelForm() {
  if (editingId.value) resetForm();
  showForm.value = false;
}

// The edited record can vanish through undo, import or another browser tab; keep the input as a new one.
watch(() => props.logs, (logs) => {
  if (editingId.value && !logs.some((l) => l.id === editingId.value)) editingId.value = null;
});
onActivated(() => {
  if (editingId.value || hasDraft()) return;
  dateStr.value = defaultDate = formatDateTimeLocalInput(new Date());
});

function onToggle(e: Event) {
  expanded.value = (e.target as HTMLDetailsElement).open;
  if (expanded.value && props.logs.length === 0) {
    showForm.value = true;
  }
}

function openForm() {
  showForm.value = true;
  if (dateStr.value === defaultDate) dateStr.value = defaultDate = formatDateTimeLocalInput(new Date());
}

const TAG_DEFS: { id: string; key: MessageKey }[] = [
  { id: 'headache', key: 'symptom.headache' },
  { id: 'fatigue', key: 'symptom.fatigue' },
  { id: 'breast', key: 'symptom.breast' },
  { id: 'hotflash', key: 'symptom.hotflash' },
  { id: 'bloating', key: 'symptom.bloating' },
  { id: 'lowmood', key: 'symptom.lowmood' },
  { id: 'calm', key: 'symptom.calm' },
];

const TAG_LABEL = Object.fromEntries(TAG_DEFS.map((d) => [d.id, d.key])) as Record<string, MessageKey>;

function toggleTag(id: string) {
  if (selectedTags.value.includes(id)) selectedTags.value = selectedTags.value.filter((x) => x !== id);
  else selectedTags.value = [...selectedTags.value, id];
}

function submit() {
  const timeH = parseDateTimeLocalInput(dateStr.value);
  if (!Number.isFinite(timeH)) return;
  const prev = props.logs.find((l) => l.id === editingId.value);
  const sameTime = prev && dateStr.value === formatDateTimeLocalInput(timeHToDate(prev.timeH));
  const entry: SymptomLog = {
    id: prev?.id ?? `sym_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    timeH: sameTime ? prev.timeH : timeH,
    mood: mood.value,
    tags: [...selectedTags.value],
  };
  if (note.value.trim()) entry.note = note.value.trim();
  if (prev) emit('update', entry);
  else emit('add', entry);
  resetForm();
  showForm.value = false;
}

async function remove(id: string) {
  const ok = await askConfirm({
    message: t('symptom.confirmDelete'),
    confirmLabel: t('events.delete'),
    destructive: true,
  });
  if (!ok) return;
  if (editingId.value === id) cancelForm();
  emit('delete', id);
}

const sortedLogs = computed(() =>
  [...props.logs].sort((a, b) => b.timeH - a.timeH).map((log) => ({
    log,
    e2: props.simulator.concentrationAt(log.timeH),
    cpa: props.simulator.cpaConcentrationAt(log.timeH),
  }))
);

const MOOD_EMOJI = ['', '😣', '😕', '😐', '🙂', '😄'];
</script>

<template>
  <details
    :open="expanded"
    @toggle="onToggle"
    class="disclosure-card bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 overflow-hidden"
  >
    <summary
      class="w-full flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-pink-500 rounded-2xl"
    >
      <span class="flex items-baseline gap-2.5 min-w-0">
        <span class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('symptom.title') }}</span>
        <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ t('symptom.count', { n: logs.length }) }}</span>
      </span>
      <ChevronDown class="disclosure-chevron w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
    </summary>

    <div class="px-4 sm:px-5 pb-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <!-- Toggle row when logs exist and form is hidden -->
      <div v-if="!showForm" class="flex justify-end">
        <button
          type="button"
          @click="openForm"
          class="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-xl text-xs font-semibold text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          <Plus class="w-3.5 h-3.5" aria-hidden="true" />
          <span>{{ t('symptom.addEntry') }}</span>
        </button>
      </div>

      <!-- On-demand compose form -->
      <form
        v-if="showForm"
        ref="formEl"
        class="rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 p-3 space-y-3"
        @submit.prevent="submit"
      >
        <div class="grid gap-3 sm:grid-cols-[14rem_1fr] items-end">
          <label class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            {{ t('symptom.time') }}
            <input
              v-model="dateStr"
              type="datetime-local"
              required
              class="mt-1 w-full min-h-10 px-2.5 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/70"
            />
          </label>
          <fieldset class="min-w-0">
            <legend class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">{{ t('symptom.mood') }}</legend>
            <div class="flex items-center gap-1 bg-slate-200/60 dark:bg-slate-900/70 p-1 rounded-xl">
              <label
                v-for="m in [1, 2, 3, 4, 5]"
                :key="m"
                class="flex-1 relative cursor-pointer"
              >
                <input
                  v-model="mood"
                  type="radio"
                  name="symptom-mood"
                  :value="m"
                  class="sr-only peer"
                />
                <span
                  class="flex items-center justify-center min-h-8 rounded-lg text-base transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-pink-500"
                  :class="mood === m
                    ? 'bg-white dark:bg-slate-700 shadow-sm'
                    : 'opacity-65 hover:opacity-100'"
                >
                  <span aria-hidden="true">{{ MOOD_EMOJI[m] }}</span>
                  <span class="sr-only">{{ m }} / 5</span>
                </span>
              </label>
            </div>
          </fieldset>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="tag in TAG_DEFS"
            :key="tag.id"
            type="button"
            :aria-pressed="selectedTags.includes(tag.id)"
            @click="toggleTag(tag.id)"
            class="min-h-8 px-2.5 rounded-full text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pink-500"
            :class="selectedTags.includes(tag.id)
              ? 'bg-pink-100 text-pink-700 dark:bg-pink-950/70 dark:text-pink-200'
              : 'bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/70 hover:bg-slate-100 dark:hover:bg-slate-800'"
          >
            {{ t(tag.key) }}
          </button>
        </div>

        <div class="flex items-center gap-2">
          <input
            v-model="note"
            type="text"
            :aria-label="t('symptom.note')"
            :placeholder="t('symptom.notePlaceholder')"
            class="flex-1 min-w-0 min-h-10 px-3 text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/70"
          />
          <button
            v-if="logs.length > 0 || editingId"
            type="button"
            :aria-label="t('events.cancel')"
            @click="cancelForm"
            class="w-10 h-10 grid place-items-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/70 shrink-0 transition-colors"
          >
            <X class="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="submit"
            class="inline-flex items-center gap-1 min-h-10 px-4 rounded-xl text-xs font-semibold bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
          >
            <component :is="editingId ? Check : Plus" class="w-4 h-4" aria-hidden="true" /> {{ t(editingId ? 'entry.editSave' : 'lab.add') }}
          </button>
        </div>
      </form>

      <!-- Clean hairline log list -->
      <ul v-if="sortedLogs.length" class="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-72 overflow-y-auto">
        <li
          v-for="item in sortedLogs"
          :key="item.log.id"
          class="py-2.5 flex items-start justify-between gap-3 text-xs"
        >
          <div class="space-y-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap tabular-nums">
              <span class="text-base leading-none" aria-hidden="true">{{ MOOD_EMOJI[item.log.mood] }}</span>
              <span class="font-semibold text-slate-700 dark:text-slate-200">{{ formatTimeH(item.log.timeH) }}</span>
              <span class="text-[11px] text-slate-500 dark:text-slate-400">E2 ≈ {{ formatE2(item.e2) }} {{ unitLabel }}</span>
              <span v-if="item.cpa > 0.1" class="text-[11px] text-slate-500 dark:text-slate-400">CPA ≈ {{ item.cpa.toFixed(1) }}</span>
            </div>
            <div v-if="item.log.tags.length" class="flex flex-wrap gap-1.5">
              <span
                v-for="tag in item.log.tags"
                :key="tag"
                class="text-[11px] text-pink-700 dark:text-pink-300"
              >#{{ TAG_LABEL[tag] ? t(TAG_LABEL[tag]) : tag }}</span>
            </div>
            <p v-if="item.log.note" class="text-slate-600 dark:text-slate-300 break-words">{{ item.log.note }}</p>
          </div>
          <div class="flex items-center shrink-0">
            <button type="button" :aria-label="t('events.edit')" :title="t('events.edit')" @click="startEdit(item.log)" class="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500">
              <Edit2 class="w-4 h-4" aria-hidden="true" />
            </button>
          <button
            type="button"
            :aria-label="t('events.delete')"
            @click="remove(item.log.id)"
            class="w-8 h-8 grid place-items-center rounded-lg text-slate-300 dark:text-slate-600 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
          >
            <Trash2 class="w-4 h-4" aria-hidden="true" />
          </button>
          </div>
        </li>
      </ul>
      <p v-else-if="!showForm" class="text-xs text-slate-400 text-center py-2">{{ t('symptom.empty') }}</p>
    </div>
  </details>
</template>
