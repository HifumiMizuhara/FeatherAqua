<script setup lang="ts">
import { ref, shallowRef, computed, watch, onMounted } from 'vue';
import { DoseEvent, FullHRTJson, LabResult } from './types';
import { DEFAULT_CALIBRATION, type CalibrationSettings } from './pk/factory';
import LabPanel from './components/LabPanel.vue';
import { DEFAULT_HRT_DATA } from './data/defaultData';
import Header from './components/Header.vue';
import MetricsCards from './components/MetricsCards.vue';
import PkChart from './components/PkChart.vue';
import EventTable from './components/EventTable.vue';
import EventModal from './components/EventModal.vue';
import ImportExportModal from './components/ImportExportModal.vue';
import { Info } from 'lucide-vue-next';
import { t, locale } from './i18n';

const STORAGE_KEY = 'featheraqua_hrt_user_data_v2';
const THEME_KEY = 'featheraqua_theme_dark';

const EMPTY_HRT_PACKAGE: FullHRTJson = {
  format: 'transmtf-hrt-tracker',
  schemaVersion: 1,
  events: [],
  settings: {},
};

// Theme state
const isDark = ref<boolean>(false);

function toggleTheme() {
  isDark.value = !isDark.value;
  applyTheme();
}

function applyTheme() {
  if (isDark.value) {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  localStorage.setItem(THEME_KEY, isDark.value ? 'true' : 'false');
}

// Data state: default is EMPTY (never auto-load example.json to avoid confusing users)
// Use shallowRef to avoid Vue deep Proxy tracking overhead across hundreds of DoseEvent objects
const hrtPackage = shallowRef<FullHRTJson>(JSON.parse(JSON.stringify(EMPTY_HRT_PACKAGE)));

// 採血結果と校正設定 (パッケージに保存され、JSON 入出力にも含まれる)
const labs = computed<LabResult[]>(() =>
  (Array.isArray(hrtPackage.value.labResults) ? hrtPackage.value.labResults : []).filter(
    (l: any) =>
      l &&
      Number.isFinite(Number(l.timeH)) &&
      Number(l.concValue) > 0 &&
      (l.unit === 'pg/ml' || l.unit === 'pmol/l')
  ).map((l: any) => ({ id: String(l.id), timeH: Number(l.timeH), concValue: Number(l.concValue), unit: l.unit }))
);

const calibration = computed<CalibrationSettings>(() => {
  const c = hrtPackage.value.settings?.calibration;
  return {
    enabled: c?.enabled ?? DEFAULT_CALIBRATION.enabled,
    mode: c?.mode === 'retrospective' ? 'retrospective' : 'causal',
  };
});

function handleAddLab(lab: LabResult) {
  hrtPackage.value = {
    ...hrtPackage.value,
    labResults: [...(hrtPackage.value.labResults ?? []), lab],
  };
}

function handleDeleteLab(id: string) {
  hrtPackage.value = {
    ...hrtPackage.value,
    labResults: (hrtPackage.value.labResults ?? []).filter((l: any) => l.id !== id),
  };
}

function handleUpdateCalibration(c: CalibrationSettings) {
  hrtPackage.value = {
    ...hrtPackage.value,
    settings: { ...(hrtPackage.value.settings ?? {}), calibration: c },
  };
}

// Modals
const isAddModalOpen = ref<boolean>(false);
const editingEvent = ref<DoseEvent | null>(null);
const isImportExportOpen = ref<boolean>(false);

// Load from localStorage or empty
onMounted(() => {
  // Theme init
  const savedTheme = localStorage.getItem(THEME_KEY);
  if (savedTheme !== null) {
    isDark.value = savedTheme === 'true';
  } else {
    isDark.value = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  applyTheme();

  // Data init: only load user's explicitly saved data
  try {
    const savedData = localStorage.getItem(STORAGE_KEY);
    if (savedData) {
      const parsed = JSON.parse(savedData);
      if (parsed && Array.isArray(parsed.events)) {
        hrtPackage.value = parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to load cached HRT data:', e);
  }
});

// 言語に合わせて <html lang> とタイトルを更新
watch(
  locale,
  (l) => {
    document.documentElement.lang = l;
    document.title = t('FeatherAqua HRT PK Simulator - 跨性别女性HRT血药浓度模拟');
  },
  { immediate: true }
);

// Watch and persist
watch(
  hrtPackage,
  (val) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(val));
    } catch (e) {
      console.warn('Failed to persist HRT data:', e);
    }
  }
);

// Event Handlers
function handleOpenAdd() {
  editingEvent.value = null;
  isAddModalOpen.value = true;
}

function handleEditEvent(ev: DoseEvent) {
  editingEvent.value = ev;
  isAddModalOpen.value = true;
}

function handleSaveEvent(saved: DoseEvent) {
  const events = [...hrtPackage.value.events];
  const idx = events.findIndex(e => e.id === saved.id);
  if (idx >= 0) {
    events[idx] = saved;
  } else {
    events.push(saved);
  }
  events.sort((a, b) => a.timeH - b.timeH);
  hrtPackage.value = {
    ...hrtPackage.value,
    events,
  };
  isAddModalOpen.value = false;
  editingEvent.value = null;
}

function handleDeleteEvent(id: string) {
  if (!confirm(t('确定要删除这条用药记录吗？'))) return;
  hrtPackage.value = {
    ...hrtPackage.value,
    events: hrtPackage.value.events.filter(e => e.id !== id),
  };
}

function handleClearAll() {
  if (!confirm(t('确定要清空当前的全部用药记录吗？此操作无法撤销。'))) return;
  hrtPackage.value = JSON.parse(JSON.stringify(EMPTY_HRT_PACKAGE));
}

function handleLoadExample() {
  if (hrtPackage.value.events.length > 0) {
    if (!confirm(t('当前已有用药记录，载入示例数据将覆盖现有记录，确定继续吗？'))) return;
  }
  hrtPackage.value = JSON.parse(JSON.stringify(DEFAULT_HRT_DATA));
}

function handleImportPackage(pkg: FullHRTJson) {
  hrtPackage.value = pkg;
}
</script>

<template>
  <div class="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 transition-colors">
    <!-- Top Header Navigation -->
    <Header
      :dark-mode="isDark"
      @toggle-dark="toggleTheme"
      @open-add-modal="handleOpenAdd"
      @open-import-export="isImportExportOpen = true"
    />

    <!-- Main Content -->
    <main class="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3.5 sm:py-6 space-y-3.5 sm:space-y-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <!-- Status Cards Summary -->
      <MetricsCards :events="hrtPackage.events" :labs="labs" :calibration="calibration" />

      <!-- Interactive PK Chart (1d, 7d, 15d, 30d, all) -->
      <PkChart
        :events="hrtPackage.events"
        :labs="labs"
        :calibration="calibration"
        :dark-mode="isDark"
        @open-add="handleOpenAdd"
        @open-import="isImportExportOpen = true"
        @load-example="handleLoadExample"
      />

      <!-- 採血記録と校正 -->
      <LabPanel
        :events="hrtPackage.events"
        :labs="labs"
        :calibration="calibration"
        @add="handleAddLab"
        @delete="handleDeleteLab"
        @update:calibration="handleUpdateCalibration"
      />

      <!-- Events List Table -->
      <EventTable
        :events="hrtPackage.events"
        @add="handleOpenAdd"
        @edit="handleEditEvent"
        @delete="handleDeleteEvent"
        @clear="handleClearAll"
        @load-example="handleLoadExample"
      />

      <!-- Clinical & Literature Footnote -->
      <div class="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-2">
        <div class="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
          <Info class="w-4 h-4 text-pink-500" />
          <span>{{ t('科学来源与药代动力学计算模型校准说明') }}</span>
        </div>
        <p class="leading-relaxed">
          {{ t('本模型基于现代高精度液相色谱-串联质谱 (LC-MS/MS) 临床文献校准。舌下含服采用双路径 Bateman 房室模型（Doll et al. 2022, Cirrincione et al. 2021）；口服途径拟合肝脏首过代谢及硫酸雌酮迟滞储库（Kuhnz et al. 1993）；透皮贴剂支持零级恒定释放模型（Hisamitsu Estrana 标定）；肌注/皮下注射基于两相迟滞水解动力学（Oriowo 1980, Schiavon 1988）；醋酸环丙孕酮 (CPA) 采用 38 小时终末消除半衰期模型。') }}
          {{ t('验血校准采用 Ornstein–Uhlenbeck 卡尔曼滤波（参考 Transmtf-HRT-Tracker）。') }}
        </p>
      </div>
    </main>

    <!-- Modals -->
    <EventModal
      :is-open="isAddModalOpen"
      :edit-event="editingEvent"
      :existing-events="hrtPackage.events"
      @close="isAddModalOpen = false"
      @save="handleSaveEvent"
    />

    <ImportExportModal
      :is-open="isImportExportOpen"
      :current-package="hrtPackage"
      @close="isImportExportOpen = false"
      @import="handleImportPackage"
    />
  </div>
</template>
