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
import SettingsPanel from './components/SettingsPanel.vue';
import { LineChart, Pill, FlaskConical, Settings2 } from 'lucide-vue-next';
import type { TabDef } from './components/Header.vue';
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

// ---- Tabs (URL ハッシュと同期: リロード / 戻る操作でもタブを保持) ----
type TabId = 'home' | 'doses' | 'labs' | 'settings';
const TAB_IDS: TabId[] = ['home', 'doses', 'labs', 'settings'];

function tabFromHash(): TabId {
  const h = window.location.hash.replace(/^#\/?/, '') as TabId;
  return TAB_IDS.includes(h) ? h : 'home';
}

const activeTab = ref<TabId>(tabFromHash());

function selectTab(id: string) {
  if (!TAB_IDS.includes(id as TabId)) return;
  if (activeTab.value !== id) {
    activeTab.value = id as TabId;
    const base = window.location.pathname + window.location.search;
    history.pushState(null, '', id === 'home' ? base : `${base}#${id}`);
  }
  window.scrollTo({ top: 0 });
}

window.addEventListener('popstate', () => {
  activeTab.value = tabFromHash();
});

const tabs = computed<TabDef[]>(() => [
  { id: 'home', label: t('概览'), icon: LineChart },
  { id: 'doses', label: t('用药记录'), icon: Pill, badge: hrtPackage.value.events.length || undefined },
  { id: 'labs', label: t('验血校准'), icon: FlaskConical, badge: labs.value.length || undefined },
  { id: 'settings', label: t('数据与设置'), icon: Settings2 },
]);

// Modals
const isAddModalOpen = ref<boolean>(false);
const editingEvent = ref<DoseEvent | null>(null);
const isImportExportOpen = ref<boolean>(false);
const importExportTab = ref<'import' | 'export'>('import');

function openImportExport(tab: 'import' | 'export') {
  importExportTab.value = tab;
  isImportExportOpen.value = true;
}

function setDark(v: boolean) {
  isDark.value = v;
  applyTheme();
}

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
  // 投薬記録・採血記録をすべて消去 (言語/テーマ設定は別キーなので保持される)
  if (!confirm(t('确定要清空全部用药记录与验血记录吗？此操作无法撤销。'))) return;
  hrtPackage.value = JSON.parse(JSON.stringify(EMPTY_HRT_PACKAGE));
}

function handleLoadExample() {
  if (hrtPackage.value.events.length > 0) {
    if (!confirm(t('当前已有用药记录，载入示例数据将覆盖现有记录，确定继续吗？'))) return;
  }
  hrtPackage.value = JSON.parse(JSON.stringify(DEFAULT_HRT_DATA));
  selectTab('home');
}

function handleImportPackage(pkg: FullHRTJson) {
  hrtPackage.value = pkg;
  selectTab('home');
}
</script>

<template>
  <div class="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 transition-colors">
    <Header
      :dark-mode="isDark"
      :tabs="tabs"
      :active-tab="activeTab"
      @toggle-dark="toggleTheme"
      @open-add-modal="handleOpenAdd"
      @select-tab="selectTab"
    />

    <main class="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-8">
      <!-- ホーム: 現在値 + グラフ。グラフは v-show で保持し、タブ切替で再描画コストを払わない -->
      <div v-show="activeTab === 'home'" class="space-y-4 sm:space-y-5">
        <MetricsCards :events="hrtPackage.events" :labs="labs" :calibration="calibration" />
        <PkChart
          :events="hrtPackage.events"
          :labs="labs"
          :calibration="calibration"
          :dark-mode="isDark"
          @open-add="handleOpenAdd"
          @open-import="openImportExport('import')"
          @load-example="handleLoadExample"
        />
      </div>

      <EventTable
        v-if="activeTab === 'doses'"
        :events="hrtPackage.events"
        @add="handleOpenAdd"
        @edit="handleEditEvent"
        @delete="handleDeleteEvent"
        @load-example="handleLoadExample"
      />

      <LabPanel
        v-if="activeTab === 'labs'"
        :events="hrtPackage.events"
        :labs="labs"
        :calibration="calibration"
        @add="handleAddLab"
        @delete="handleDeleteLab"
        @update:calibration="handleUpdateCalibration"
      />

      <SettingsPanel
        v-if="activeTab === 'settings'"
        :dark-mode="isDark"
        :event-count="hrtPackage.events.length"
        :lab-count="labs.length"
        @set-dark="setDark"
        @open-import="openImportExport('import')"
        @open-export="openImportExport('export')"
        @load-example="handleLoadExample"
        @clear-all="handleClearAll"
      />
    </main>

    <EventModal
      :is-open="isAddModalOpen"
      :edit-event="editingEvent"
      :existing-events="hrtPackage.events"
      @close="isAddModalOpen = false"
      @save="handleSaveEvent"
    />

    <ImportExportModal
      :is-open="isImportExportOpen"
      :initial-tab="importExportTab"
      :current-package="hrtPackage"
      @close="isImportExportOpen = false"
      @import="handleImportPackage"
    />
  </div>
</template>
