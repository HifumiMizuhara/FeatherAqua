<script setup lang="ts">
import { ref, computed } from 'vue';
import { DoseEvent, FullHRTJson } from '../types';
import { DEFAULT_HRT_DATA } from '../data/defaultData';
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
  currentPackage: FullHRTJson;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'import', data: FullHRTJson): void;
}>();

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
}

function readFile(file: File) {
  importError.value = '';
  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const content = event.target?.result as string;
      pastedJsonText.value = content;
      processImport(content);
    } catch (err: any) {
      importError.value = `解析失败: ${err.message || '无效的JSON'}`;
    }
  };
  reader.readAsText(file);
}

function processImport(rawText?: string) {
  importError.value = '';
  const text = rawText || pastedJsonText.value;
  if (!text.trim()) {
    importError.value = '请选择文件或粘贴JSON文本';
    return;
  }

  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('导入内容必须为有效的JSON对象');
    }

    if (!Array.isArray(parsed.events)) {
      throw new Error('JSON必须包含"events"数组');
    }

    // Preserve all metadata while replacing/updating events
    const packageToSave: FullHRTJson = {
      format: parsed.format || 'transmtf-hrt-tracker',
      schemaVersion: parsed.schemaVersion || 1,
      ...parsed, // Overwrites metadata with imported properties
      events: parsed.events.map((e: any, idx: number) => ({
        id: e.id || `dose_${idx}_${Date.now()}`,
        route: e.route || 'oral',
        ester: e.ester || 'E2',
        timeH: Number(e.timeH || 0),
        doseMG: Number(e.doseMG || 0),
        weightKG: Number(e.weightKG || 60),
        extras: e.extras || {},
      })),
    };

    emit('import', packageToSave);
    emit('close');
  } catch (err: any) {
    importError.value = `导入错误: ${err.message}`;
  }
}

function loadDefaultExample() {
  emit('import', JSON.parse(JSON.stringify(DEFAULT_HRT_DATA)));
  emit('close');
}

function downloadJsonFile() {
  const blob = new Blob([exportJsonString.value], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hrt-tracker-export-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function copyToClipboard() {
  navigator.clipboard.writeText(exportJsonString.value).then(() => {
    copySuccess.value = true;
    setTimeout(() => {
      copySuccess.value = false;
    }, 2000);
  });
}
</script>

<template>
  <div v-if="isOpen" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
    <div class="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-xl max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden">
      <!-- Header with Tabs -->
      <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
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
              导入 (JSON)
            </button>
            <button
              @click="activeTab = 'export'"
              class="px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg transition-all"
              :class="activeTab === 'export' 
                ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm' 
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
            >
              导出 (JSON)
            </button>
          </div>
        </div>
        <button
          @click="emit('close')"
          class="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X class="w-5 h-5" />
        </button>
      </div>

      <!-- Tab Content: IMPORT -->
      <div v-if="activeTab === 'import'" class="p-4 sm:p-6 overflow-y-auto space-y-4">
        <!-- Drag & Drop Zone -->
        <div
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="isDragging = false"
          @drop.prevent="handleFileDrop"
          class="border-2 border-dashed rounded-2xl p-4 sm:p-6 text-center transition-all cursor-pointer flex flex-col items-center justify-center"
          :class="isDragging 
            ? 'border-pink-500 bg-pink-50/50 dark:bg-pink-950/20' 
            : 'border-slate-200 dark:border-slate-700 hover:border-pink-400 dark:hover:border-pink-600'"
        >
          <Upload class="w-7 h-7 sm:w-8 sm:h-8 text-pink-500 mb-2" />
          <p class="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
            拖拽 JSON 文件至此处
          </p>
          <p class="text-[11px] sm:text-xs text-slate-400 mt-1">或者点击下方选择本地文件</p>
          <input
            type="file"
            accept=".json,application/json"
            @change="handleFileInput"
            class="hidden"
            id="file-upload-input"
          />
          <label
            for="file-upload-input"
            class="mt-3 px-4 py-1.5 text-xs font-medium rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            浏览文件
          </label>
        </div>

        <!-- Or Paste Raw JSON -->
        <div>
          <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            或直接粘贴 JSON 字符串 (完整覆盖元数据)：
          </label>
          <textarea
            v-model="pastedJsonText"
            rows="4"
            placeholder="{\n  &quot;format&quot;: &quot;transmtf-hrt-tracker&quot;,\n  &quot;schemaVersion&quot;: 1,\n  &quot;events&quot;: [...]\n}"
            class="w-full p-3 font-mono text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
          ></textarea>
        </div>

        <!-- Error Message -->
        <div v-if="importError" class="flex items-center gap-2 p-3 text-xs text-red-600 bg-red-50 dark:bg-red-950/40 rounded-xl border border-red-200 dark:border-red-900">
          <AlertCircle class="w-4 h-4 flex-shrink-0" />
          <span>{{ importError }}</span>
        </div>

        <!-- Reset to default button -->
        <div class="flex items-center justify-between pt-1">
          <button
            type="button"
            @click="loadDefaultExample"
            class="flex items-center gap-1.5 text-xs font-medium text-pink-600 dark:text-pink-400 hover:underline"
          >
            <RotateCcw class="w-3.5 h-3.5" /> 载入系统内置 example.json 示例数据
          </button>
        </div>
      </div>

      <!-- Tab Content: EXPORT -->
      <div v-if="activeTab === 'export'" class="p-4 sm:p-6 overflow-y-auto space-y-4">
        <div>
          <div class="flex items-center justify-between mb-1">
            <label class="text-xs font-semibold text-slate-600 dark:text-slate-400">
              当前导出的 JSON 记录 (包含 {{ currentPackage.events.length }} 条事件与元数据):
            </label>
            <button
              @click="copyToClipboard"
              class="flex items-center gap-1 text-xs text-pink-600 dark:text-pink-400 hover:underline"
            >
              <CheckCircle v-if="copySuccess" class="w-3.5 h-3.5 text-emerald-500" />
              <Copy v-else class="w-3.5 h-3.5" />
              <span>{{ copySuccess ? '已复制到剪贴板!' : '复制内容' }}</span>
            </button>
          </div>
          <textarea
            readonly
            :value="exportJsonString"
            rows="8"
            class="w-full p-3 font-mono text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none select-all"
          ></textarea>
        </div>

        <div class="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl">
          <CheckCircle class="w-4 h-4 text-emerald-500 flex-shrink-0" />
          <span>导出的文件与 Featherline / Transmtf 完全兼容，可直接用于跨设备同步或备份。</span>
        </div>
      </div>

      <!-- Footer -->
      <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50/50 dark:bg-slate-900/50">
        <button
          type="button"
          @click="emit('close')"
          class="px-4 py-2 text-sm font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          关闭
        </button>
        <button
          v-if="activeTab === 'import'"
          type="button"
          @click="processImport()"
          class="flex items-center gap-1.5 px-4 sm:px-5 py-2 text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
        >
          <Upload class="w-4 h-4" /> 确认导入并覆盖元数据
        </button>
        <button
          v-if="activeTab === 'export'"
          type="button"
          @click="downloadJsonFile"
          class="flex items-center gap-1.5 px-4 sm:px-5 py-2 text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
        >
          <Download class="w-4 h-4" /> 下载 .json 文件
        </button>
      </div>
    </div>
  </div>
</template>
