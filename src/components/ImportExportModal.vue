<script setup lang="ts">
import { ref, shallowRef, computed, watch, onUnmounted } from 'vue';
import type { FullHRTJson } from '../types';
import { parsePackage } from '../data/parsePackage';
import { t } from '../i18n';
import {
  X,
  Upload,
  Download,
  Copy,
  FileJson,
  CheckCircle,
  AlertCircle,
  RotateCcw
} from 'lucide-vue-next';

const props = defineProps<{
  isOpen: boolean;
  demo: boolean;
  recovering: boolean;
  currentPackage: FullHRTJson;
  initialTab?: 'import' | 'export';
}>();

const emit = defineEmits<{
  (e: 'loadExample'): void;
  (e: 'close'): void;
  (e: 'import', data: FullHRTJson): void;
}>();

// Lock body scroll when modal is open
watch(
  () => props.isOpen,
  (open) => {
    resetPreview();
    pastedJsonText.value = '';
    if (open) activeTab.value = props.initialTab ?? 'import';
    if (typeof document !== 'undefined') {
      if (open) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = '';
      }
    }
  }
);

onUnmounted(() => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = '';
  }
});

const activeTab = ref<'import' | 'export'>('import');
const pastedJsonText = ref<string>('');
const importError = ref<string>('');
const copySuccess = ref<boolean>(false);
const isDragging = ref<boolean>(false);

// Generated export json string
const exportJsonString = computed(() => {
  return JSON.stringify(props.currentPackage, null, 2);
});

function handleFileDrop(e: DragEvent) {
  isDragging.value = false;
  const file = e.dataTransfer?.files[0];
  if (file) {
    readFile(file);
  }
}

function handleFileInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const file = target.files?.[0];
  if (file) {
    readFile(file);
  }
  target.value = '';
}

const preview = shallowRef<FullHRTJson | null>(null);
const repairs = shallowRef<string[]>([]);
const replacement = computed(() => t(props.demo ? 'misc.replaceDemo' : props.recovering ? 'misc.replaceBroken' : 'misc.replace'));
let readId = 0;

function resetPreview() {
  readId++;
  preview.value = null;
  repairs.value = [];
  importError.value = '';
}

async function readFile(file: File) {
  resetPreview();
  pastedJsonText.value = '';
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

function processImport() {
  if (!preview.value) return preparePreview();
  if (!confirm(replacement.value)) return;
  emit('import', preview.value);
  emit('close');
}

function loadDefaultExample() {
  emit('loadExample');
  emit('close');
}

function downloadJsonFile() {
  const blob = new Blob([exportJsonString.value], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${props.demo ? 'demo' : 'hrt-tracker'}-export-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyToClipboard() {
  const text = exportJsonString.value;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('Clipboard API unavailable');
    }
    copySuccess.value = true;
    setTimeout(() => {
      copySuccess.value = false;
    }, 2000);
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
      if (ok) {
        copySuccess.value = true;
        setTimeout(() => {
          copySuccess.value = false;
        }, 2000);
      }
    } catch {
      // Ignore if clipboard is blocked
    }
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      @click.self="emit('close')"
    >
      <div class="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-xl max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
        <!-- Header with Tabs -->
        <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <div class="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300 shrink-0">
              <FileJson class="w-4 h-4" />
            </div>
            <div class="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <button
                @click="activeTab = 'import'"
                class="px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg transition-all"
                :class="activeTab === 'import' 
                  ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm' 
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
              >
                {{ t('misc.import') }}
              </button>
              <button
                @click="activeTab = 'export'"
                class="px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg transition-all"
                :class="activeTab === 'export' 
                  ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm' 
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
              >
                {{ t('misc.export') }}
              </button>
            </div>
          </div>
          <button
            @click="emit('close')"
            class="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <p v-if="demo" class="px-5 py-2 bg-amber-100 text-amber-950 text-xs">{{ t('misc.demoMode') }}</p>
        <!-- Tab Content: IMPORT -->
        <div v-if="activeTab === 'import'" class="p-4 sm:p-6 overflow-y-auto space-y-4 overscroll-contain">
          <!-- File selection zone -->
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
            class="border-2 border-dashed rounded-2xl p-4 sm:p-5 text-center transition-all cursor-pointer flex flex-col items-center justify-center block"
            :class="isDragging 
              ? 'border-pink-500 bg-pink-50/50 dark:bg-pink-950/20' 
              : 'border-slate-200 dark:border-slate-700 hover:border-pink-400 dark:hover:border-pink-600 bg-slate-50/50 dark:bg-slate-800/30'"
          >
            <Upload class="w-6 h-6 sm:w-8 sm:h-8 text-pink-500 mb-1.5" />
            <p class="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
              {{ t('misc.drop') }}
            </p>
            <span class="mt-2 px-3 py-1 text-xs font-medium rounded-lg bg-pink-50 text-pink-600 dark:bg-pink-950/50 dark:text-pink-300 border border-pink-200 dark:border-pink-800">
              {{ t('misc.browse') }}
            </span>
          </label>

          <!-- Or Paste Raw JSON -->
          <div>
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {{ t('misc.paste') }}
            </label>
            <textarea
              v-model="pastedJsonText"
              @input="resetPreview"
              rows="4"
              placeholder="{\n  &quot;format&quot;: &quot;transmtf-hrt-tracker&quot;,\n  &quot;events&quot;: [...]\n}"
              class="w-full p-2.5 font-mono text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            ></textarea>
          </div>

          <div v-if="preview" role="status" class="rounded-xl p-3 text-sm bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <p>{{ t('misc.before') }} {{ t('nav.summary', { n: currentPackage.events.length, m: currentPackage.labResults?.length ?? 0 }) }}</p>
            <p>{{ t('misc.after') }} {{ t('nav.summary', { n: preview.events.length, m: preview.labResults?.length ?? 0 }) }}</p>
            <details v-if="repairs.length" class="my-2">
              <summary class="cursor-pointer">{{ t('misc.repairedPreview', { n: repairs.length }) }}</summary>
              <pre class="max-h-32 overflow-auto text-xs">{{ repairs.join('\n') }}</pre>
            </details>
            <p class="mt-1 font-semibold">{{ replacement }}</p>
          </div>

          <div v-if="importError" class="flex items-center gap-2 p-3 text-xs text-red-600 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900">
            <AlertCircle class="w-4 h-4 flex-shrink-0" />
            <span role="alert" class="whitespace-pre-line break-all">{{ importError }}</span>
          </div>

          <!-- Reset to default button -->
          <div class="flex items-center justify-between pt-1">
            <button
              type="button"
              @click="loadDefaultExample"
              class="flex items-center gap-1.5 text-xs font-medium text-pink-600 dark:text-pink-400 hover:underline"
            >
              <RotateCcw class="w-3.5 h-3.5" /> {{ t('misc.demo') }}
            </button>
          </div>
        </div>

        <!-- Tab Content: EXPORT -->
        <div v-if="activeTab === 'export'" class="p-4 sm:p-6 overflow-y-auto space-y-4 overscroll-contain">
          <div>
            <div class="flex items-center justify-between mb-1">
              <label class="text-xs font-semibold text-slate-600 dark:text-slate-400">
                {{ t('misc.exportSummary', { n: currentPackage.events.length, m: (currentPackage.labResults ?? []).length }) }}
              </label>
              <button
                @click="copyToClipboard"
                class="flex items-center gap-1 text-xs text-pink-600 dark:text-pink-400 hover:underline"
              >
                <CheckCircle v-if="copySuccess" class="w-3.5 h-3.5 text-emerald-500" />
                <Copy v-else class="w-3.5 h-3.5" />
                <span>{{ copySuccess ? t('misc.copied') : t('misc.copy') }}</span>
              </button>
            </div>
            <textarea
              readonly
              :value="exportJsonString"
              rows="7"
              class="w-full p-2.5 font-mono text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none select-all"
            ></textarea>
          </div>

          <div class="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-2.5 sm:p-3 rounded-xl">
            <CheckCircle class="w-4 h-4 text-emerald-500 flex-shrink-0" />
            <span>{{ t('misc.compatibility') }}</span>
          </div>
        </div>

        <!-- Footer -->
        <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5 sm:gap-3 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
          <button
            type="button"
            @click="emit('close')"
            class="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {{ t('misc.close') }}
          </button>
          <button
            v-if="activeTab === 'import'"
            type="button"
            @click="processImport()"
            class="flex items-center gap-1.5 px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
          >
            <Upload class="w-4 h-4" /> {{ t(preview ? 'misc.confirm' : 'misc.preview') }}
          </button>
          <button
            v-if="activeTab === 'export'"
            type="button"
            @click="downloadJsonFile"
            class="flex items-center gap-1.5 px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
          >
            <Download class="w-4 h-4" /> {{ t('misc.download') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
