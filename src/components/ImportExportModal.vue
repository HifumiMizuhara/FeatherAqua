<script setup lang="ts">
import { ref, shallowRef, computed, watch, nextTick, onUnmounted } from 'vue';
import type { FullHRTJson, LabResult, Routine } from '../types';
import { parsePackage } from '../data/parsePackage';
import { mergePackages } from '../data/mergePackage';
import { exportEventsCsv, exportLabsCsv, exportPackageJson, exportScheduleIcs } from '../data/exporters';
import { markBackupDone } from '../composables/useBackup';
import { askConfirm } from '../composables/useConfirm';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { t } from '../i18n';
import {
  X,
  Upload,
  Download,
  Copy,
  FileJson,
  FileSpreadsheet,
  Calendar,
  Printer,
  CheckCircle,
  AlertCircle,
} from 'lucide-vue-next';

const props = defineProps<{
  isOpen: boolean;
  recovering: boolean;
  currentPackage: FullHRTJson;
  initialTab?: 'import' | 'export';
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'import', data: FullHRTJson): void;
  (e: 'openReport'): void;
}>();

const dialog = ref<HTMLDialogElement>();
const importTabBtn = ref<HTMLButtonElement>();
const exportTabBtn = ref<HTMLButtonElement>();
let teardownLightDismiss: (() => void) | null = null;

const activeTab = ref<'import' | 'export'>('import');
const importMode = ref<'replace' | 'merge'>('replace');
const pastedJsonText = ref<string>('');
const importError = ref<string>('');
const copyState = ref<'idle' | 'ok' | 'error'>('idle');
const isDragging = ref<boolean>(false);

const hasExisting = computed(
  () => props.currentPackage.events.length > 0 || (props.currentPackage.labResults?.length ?? 0) > 0
);

watch(
  () => props.isOpen,
  async (open) => {
    resetPreview();
    pastedJsonText.value = '';
    copyState.value = 'idle';
    if (open) {
      activeTab.value = props.initialTab ?? 'import';
      importMode.value = props.recovering || !hasExisting.value ? 'replace' : 'merge';
      await nextTick();
      const el = dialog.value;
      if (el && !el.open) el.showModal();
      if (el && !teardownLightDismiss) {
        teardownLightDismiss = useLightDismissFallback(el, requestClose);
      }
    } else if (dialog.value?.open) {
      dialog.value.close();
    }
  }
);

onUnmounted(() => {
  teardownLightDismiss?.();
});

function onDialogClose() {
  // Ignore a queued close event if the dialog has already reopened.
  if (props.isOpen && !dialog.value?.open) emit('close');
}

async function requestClose() {
  if (pastedJsonText.value.trim() && !await askConfirm({
    message: t('entry.discard'),
    confirmLabel: t('entry.discardOk'),
    destructive: true,
  })) return;
  emit('close');
}

function onTabKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    activeTab.value = activeTab.value === 'import' ? 'export' : 'import';
    (activeTab.value === 'import' ? importTabBtn.value : exportTabBtn.value)?.focus();
  }
}

const exportJsonString = computed(() => {
  if (!props.isOpen || activeTab.value !== 'export') return '';
  return JSON.stringify(props.currentPackage, null, 2);
});

const preview = shallowRef<FullHRTJson | null>(null);
const repairs = shallowRef<string[]>([]);
const mergePlan = computed(() => {
  if (!preview.value || importMode.value !== 'merge') return null;
  return mergePackages(props.currentPackage, preview.value);
});
const replacement = computed(() =>
  t(props.recovering ? 'misc.replaceBroken' : importMode.value === 'merge' ? 'misc.mergeConfirm' : 'misc.replace')
);
let readId = 0;

function resetPreview() {
  readId++;
  preview.value = null;
  repairs.value = [];
  importError.value = '';
}

function handleFileDrop(e: DragEvent) {
  isDragging.value = false;
  const file = e.dataTransfer?.files[0];
  if (file) readFile(file);
}

function handleFileInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const file = target.files?.[0];
  if (file) readFile(file);
  target.value = '';
}

async function readFile(file: File) {
  resetPreview();
  const id = readId;
  try {
    const text = await file.text();
    if (id !== readId) return;
    pastedJsonText.value = text;
    preparePreview();
  } catch {
    if (id === readId) importError.value = t('misc.readError');
  }
}

function preparePreview() {
  resetPreview();
  if (!pastedJsonText.value.trim()) {
    importError.value = t('misc.missingInput');
    return;
  }
  try {
    preview.value = parsePackage(pastedJsonText.value, repairs.value);
  } catch (err) {
    importError.value = t('misc.invalidFields', { msg: (err as Error).message });
  }
}

async function processImport() {
  if (!preview.value) return preparePreview();
  const ok = await askConfirm({
    message: replacement.value,
    confirmLabel: t(importMode.value === 'merge' ? 'misc.mergeAction' : 'misc.confirm'),
    destructive: importMode.value !== 'merge',
  });
  if (!ok) return;
  const result = importMode.value === 'merge' && mergePlan.value
    ? mergePlan.value.merged
    : preview.value;
  emit('import', result);
  emit('close');
}

function downloadJsonFile() {
  exportPackageJson(props.currentPackage);
  markBackupDone();
}

function onExportEventsCsv() {
  exportEventsCsv(props.currentPackage.events);
}

function onExportLabsCsv() {
  exportLabsCsv((props.currentPackage.labResults ?? []) as LabResult[]);
}

function onExportIcs() {
  const routines = (props.currentPackage.settings?.routines ?? []) as Routine[];
  exportScheduleIcs(routines, props.currentPackage.events);
}

const hasIcsItems = computed(() => {
  const routines = (props.currentPackage.settings?.routines ?? []) as Routine[];
  return routines.some((r) => r.enabled) || props.currentPackage.events.some((e) => e.route === 'patchApply');
});

async function copyToClipboard() {
  const text = exportJsonString.value;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('Clipboard API unavailable');
    }
    copyState.value = 'ok';
    markBackupDone();
    setTimeout(() => { copyState.value = 'idle'; }, 2000);
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      copyState.value = ok ? 'ok' : 'error';
      if (ok) {
        markBackupDone();
        setTimeout(() => { copyState.value = 'idle'; }, 2000);
      }
    } catch {
      copyState.value = 'error';
    }
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      closedby="closerequest"
      aria-labelledby="io-dialog-title"
      class="io-dialog"
      @cancel.self.prevent="requestClose"
      @close="onDialogClose"
    >
      <div class="io-sheet">
        <!-- Header with accessible tabs -->
        <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            <h1 id="io-dialog-title" class="sr-only">{{ t('misc.import') }} / {{ t('misc.export') }}</h1>
            <div class="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300 shrink-0">
              <FileJson class="w-4 h-4" aria-hidden="true" />
            </div>
            <div
              class="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl"
              role="tablist"
              :aria-label="t('nav.data')"
              @keydown="onTabKeydown"
            >
              <button
                ref="importTabBtn"
                id="io-tab-import"
                type="button"
                role="tab"
                :aria-selected="activeTab === 'import'"
                :tabindex="activeTab === 'import' ? 0 : -1"
                @click="activeTab = 'import'"
                class="relative px-3 min-h-9 text-xs font-semibold rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
                :class="activeTab === 'import'
                  ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm io-tab-active'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
              >
                {{ t('misc.import') }}
              </button>
              <button
                ref="exportTabBtn"
                id="io-tab-export"
                type="button"
                role="tab"
                :aria-selected="activeTab === 'export'"
                :tabindex="activeTab === 'export' ? 0 : -1"
                @click="activeTab = 'export'"
                class="relative px-3 min-h-9 text-xs font-semibold rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
                :class="activeTab === 'export'
                  ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm io-tab-active'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
              >
                {{ t('misc.export') }}
              </button>
            </div>
          </div>
          <button
            type="button"
            @click="requestClose"
            :aria-label="t('misc.close')"
            class="w-10 h-10 grid place-items-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
          >
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <!-- Tab Panel: IMPORT -->
        <div
          v-show="activeTab === 'import'"
          role="tabpanel"
          aria-labelledby="io-tab-import"
          class="p-4 sm:p-6 overflow-y-auto space-y-4 overscroll-contain flex-1 min-h-0"
        >
          <!-- Merge vs Replace selector -->
          <div v-if="hasExisting && !recovering" class="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl" role="radiogroup" :aria-label="t('misc.importMode')">
            <button
              type="button"
              role="radio"
              :aria-checked="importMode === 'merge'"
              @click="importMode = 'merge'"
              class="min-h-9 rounded-lg text-xs font-semibold transition-colors"
              :class="importMode === 'merge' ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm' : 'text-slate-600 dark:text-slate-400'"
            >{{ t('misc.modeMerge') }}</button>
            <button
              type="button"
              role="radio"
              :aria-checked="importMode === 'replace'"
              @click="importMode = 'replace'"
              class="min-h-9 rounded-lg text-xs font-semibold transition-colors"
              :class="importMode === 'replace' ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm' : 'text-slate-600 dark:text-slate-400'"
            >{{ t('misc.modeReplace') }}</button>
          </div>

          <input
            type="file"
            accept=".json,application/json"
            @change="handleFileInput"
            class="hidden"
            id="file-upload-input"
          />
          <label
            for="file-upload-input"
            @dragover.prevent="isDragging = true"
            @dragleave.prevent="isDragging = false"
            @drop.prevent="handleFileDrop"
            class="border-2 border-dashed rounded-2xl p-4 sm:p-5 text-center transition-colors cursor-pointer flex flex-col items-center justify-center"
            :class="isDragging
              ? 'border-pink-500 bg-pink-50/50 dark:bg-pink-950/20'
              : 'border-slate-200 dark:border-slate-700 hover:border-pink-400 dark:hover:border-pink-600 bg-slate-50/50 dark:bg-slate-800/30'"
          >
            <Upload class="w-6 h-6 sm:w-8 sm:h-8 text-pink-500 mb-1.5" aria-hidden="true" />
            <p class="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">{{ t('misc.drop') }}</p>
            <span class="mt-2 px-3 py-1 text-xs font-medium rounded-lg bg-pink-50 text-pink-600 dark:bg-pink-950/50 dark:text-pink-300 border border-pink-200 dark:border-pink-800">
              {{ t('misc.browse') }}
            </span>
          </label>

          <div>
            <label for="import-json-textarea" class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {{ t('misc.paste') }}
            </label>
            <textarea
              id="import-json-textarea"
              v-model="pastedJsonText"
              @input="resetPreview"
              rows="5"
              placeholder='{"format": "transmtf-hrt-tracker", "events": [...]}'
              class="w-full p-2.5 font-mono text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            ></textarea>
          </div>

          <div v-if="preview" role="status" class="rounded-xl p-3 text-sm bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-100 border border-amber-200 dark:border-amber-900 space-y-1">
            <p>{{ t('misc.before') }}: {{ t('nav.summary', { n: currentPackage.events.length, m: currentPackage.labResults?.length ?? 0 }) }}</p>
            <p v-if="mergePlan">
              {{ t('misc.mergeStats', {
                ea: mergePlan.stats.eventsAdded,
                es: mergePlan.stats.eventsSkipped,
                la: mergePlan.stats.labsAdded,
                ls: mergePlan.stats.labsSkipped,
              }) }}
            </p>
            <p v-else>{{ t('misc.after') }}: {{ t('nav.summary', { n: preview.events.length, m: preview.labResults?.length ?? 0 }) }}</p>
            <details v-if="repairs.length" class="my-1">
              <summary class="cursor-pointer">{{ t('misc.repairedPreview', { n: repairs.length }) }}</summary>
              <pre class="max-h-32 overflow-auto text-xs">{{ repairs.join('\n') }}</pre>
            </details>
            <p class="mt-1 font-semibold">{{ replacement }}</p>
          </div>

          <div v-if="importError" class="flex items-start gap-2 p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900">
            <AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
            <span role="alert" class="whitespace-pre-line break-all">{{ importError }}</span>
          </div>
        </div>

        <!-- Tab Panel: EXPORT -->
        <div
          v-show="activeTab === 'export'"
          role="tabpanel"
          aria-labelledby="io-tab-export"
          class="p-4 sm:p-6 overflow-y-auto space-y-4 overscroll-contain flex-1 min-h-0"
        >
          <!-- Extra formats: CSV / ICS / Print Report -->
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              :disabled="currentPackage.events.length === 0"
              @click="onExportEventsCsv"
              class="flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <FileSpreadsheet class="w-4 h-4 text-emerald-500" aria-hidden="true" /> {{ t('misc.csvEvents') }}
            </button>
            <button
              type="button"
              :disabled="(currentPackage.labResults?.length ?? 0) === 0"
              @click="onExportLabsCsv"
              class="flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <FileSpreadsheet class="w-4 h-4 text-rose-500" aria-hidden="true" /> {{ t('misc.csvLabs') }}
            </button>
            <button
              type="button"
              :disabled="!hasIcsItems"
              @click="onExportIcs"
              class="flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <Calendar class="w-4 h-4 text-indigo-500" aria-hidden="true" /> {{ t('misc.icsExport') }}
            </button>
            <button
              type="button"
              :disabled="currentPackage.events.length === 0"
              @click="emit('close'); emit('openReport')"
              class="flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <Printer class="w-4 h-4 text-pink-500" aria-hidden="true" /> {{ t('report.openBtn') }}
            </button>
          </div>

          <div>
            <div class="flex items-center justify-between gap-2 mb-1">
              <label for="export-json-textarea" class="text-xs font-semibold text-slate-600 dark:text-slate-400">
                {{ t('misc.exportSummary', { n: currentPackage.events.length, m: (currentPackage.labResults ?? []).length }) }}
              </label>
              <button
                type="button"
                @click="copyToClipboard"
                class="flex items-center gap-1 min-h-8 px-2 rounded-lg text-xs font-medium text-pink-600 dark:text-pink-400 hover:underline shrink-0"
              >
                <CheckCircle v-if="copyState === 'ok'" class="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                <AlertCircle v-else-if="copyState === 'error'" class="w-3.5 h-3.5 text-red-500" aria-hidden="true" />
                <Copy v-else class="w-3.5 h-3.5" aria-hidden="true" />
                <span>{{ copyState === 'ok' ? t('misc.copied') : copyState === 'error' ? t('misc.copyFailed') : t('misc.copy') }}</span>
              </button>
            </div>
            <textarea
              id="export-json-textarea"
              readonly
              :value="exportJsonString"
              rows="7"
              class="w-full p-2.5 font-mono text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500 select-all"
            ></textarea>
          </div>

          <div class="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl">
            <CheckCircle class="w-4 h-4 text-emerald-500 flex-shrink-0" aria-hidden="true" />
            <span>{{ t('misc.compatibility') }}</span>
          </div>
        </div>

        <!-- Footer -->
        <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5 sm:gap-3 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
          <button
            type="button"
            @click="requestClose"
            class="min-h-11 px-4 text-xs sm:text-sm font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {{ t('misc.close') }}
          </button>
          <button
            v-if="activeTab === 'import'"
            type="button"
            @click="processImport()"
            class="flex items-center gap-1.5 min-h-11 px-5 text-xs sm:text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors"
          >
            <Upload class="w-4 h-4" aria-hidden="true" />
            {{ t(preview ? (importMode === 'merge' ? 'misc.mergeAction' : 'misc.confirm') : 'misc.preview') }}
          </button>
          <button
            v-else
            type="button"
            @click="downloadJsonFile"
            class="flex items-center gap-1.5 min-h-11 px-5 text-xs sm:text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors"
          >
            <Download class="w-4 h-4" aria-hidden="true" /> {{ t('misc.download') }}
          </button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.io-dialog {
  @apply bg-transparent text-slate-900 dark:text-slate-100 p-0 w-full max-w-xl max-h-[92dvh] sm:max-h-[90dvh] m-auto;
}
.io-sheet {
  @apply bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden max-h-[90dvh];
  padding-bottom: env(safe-area-inset-bottom);
}
.io-tab-active::after {
  content: "";
  position: absolute;
  inset: auto 0.5rem 0;
  border-block-end: 2px solid theme('colors.pink.500');
}
@media (max-width: 639px) {
  .io-dialog {
    @apply max-w-none m-0 mt-auto;
  }
  .io-sheet {
    @apply rounded-b-none border-x-0 border-b-0 max-h-[92dvh];
  }
}
</style>
