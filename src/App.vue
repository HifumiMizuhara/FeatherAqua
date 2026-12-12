<script setup lang="ts">
import { ref, shallowRef, computed, watch, onMounted } from 'vue';
import { DoseEvent, FullHRTJson, LabResult } from './types';
import type { Entry } from './data/doseEntry';
import { useRecords, emptyPackage } from './data/records';
import { createSimulator, readCalibrationSettings, writeCalibrationSettings, type CalibrationSettings } from './pk/factory';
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

const THEME_KEY = 'featheraqua_theme_dark';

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
  try { localStorage.setItem(THEME_KEY, String(isDark.value)); } catch { /* session only */ }
}

const { current: hrtPackage, demo, status, save, unreadable, repairs, loadError, importRecords } = useRecords();
const labs = computed<LabResult[]>(() => hrtPackage.value.labResults ?? []);
const calibration = computed<CalibrationSettings>(() => readCalibrationSettings(hrtPackage.value.settings));
const simulator = computed(() => createSimulator(hrtPackage.value.events, labs.value, calibration.value));

function downloadOriginal() {
  if (unreadable === null) return;
  const url = URL.createObjectURL(new Blob([unreadable], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'featheraqua-recovery.json';
  a.click();
  URL.revokeObjectURL(url);
}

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
    settings: writeCalibrationSettings(hrtPackage.value.settings, c),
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
  { id: 'home', label: t('nav.overview'), icon: LineChart },
  { id: 'doses', label: t('nav.medication'), icon: Pill, badge: hrtPackage.value.events.length || undefined },
  { id: 'labs', label: t('nav.labs'), icon: FlaskConical, badge: labs.value.length || undefined },
  { id: 'settings', label: t('nav.settings'), icon: Settings2 },
]);

// Modals
const isAddModalOpen = ref<boolean>(false);
const copyingEvent = shallowRef<DoseEvent | null>(null);
const editingEvent = shallowRef<DoseEvent | null>(null);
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
  let savedTheme = null;
  try { savedTheme = localStorage.getItem(THEME_KEY); } catch { /* session only */ }
  if (savedTheme !== null) {
    isDark.value = savedTheme === 'true';
  } else {
    isDark.value = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  applyTheme();

});

// 言語に合わせて <html lang> とタイトルを更新
watch(
  locale,
  (l) => {
    document.documentElement.lang = l;
    document.title = t('metrics.title');
  },
  { immediate: true }
);

// Event Handlers
function handleOpenAdd() {
  copyingEvent.value = null;
  editingEvent.value = null;
  isAddModalOpen.value = true;
}

function handleEditEvent(ev: DoseEvent) {
  copyingEvent.value = null;
  editingEvent.value = ev;
  isAddModalOpen.value = true;
}

function handleCopyEvent(ev: DoseEvent) {
  handleOpenAdd();
  copyingEvent.value = ev;
}

function updateFavorites(doseFavorites: Entry[][]) {
  const data = hrtPackage.value;
  hrtPackage.value = { ...data, settings: { ...data.settings, doseFavorites } };
}

const undo = shallowRef<{ before: DoseEvent[]; after: DoseEvent[]; message: string } | null>(null);
let toastTimer: ReturnType<typeof setTimeout>;
watch(() => hrtPackage.value.events, events => {
  if (undo.value?.after !== events) undo.value = null;
}, { flush: 'sync' });

function handleSaveEvent(batch: DoseEvent[]) {
  if (!isAddModalOpen.value) return;
  const before = hrtPackage.value.events;
  const after = [...before.filter(e => e.id !== editingEvent.value?.id), ...batch].sort((a, b) => a.timeH - b.timeH);
  hrtPackage.value = { ...hrtPackage.value, events: after };
  const message = demo.value ? 'entry.demoSaved'
    : status.value !== 'saved' ? 'entry.temp'
    : batch[0].timeH > Date.now() / 3600000 ? 'entry.planned'
    : editingEvent.value ? 'entry.changed' : 'entry.saved';
  undo.value = { before, after, message: t(message, { n: batch.length }) };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { undo.value = null; }, 10000);
  isAddModalOpen.value = false;
  editingEvent.value = copyingEvent.value = null;
}

function undoSave() {
  if (undo.value?.after === hrtPackage.value.events) {
    hrtPackage.value = { ...hrtPackage.value, events: undo.value.before };
  }
}

function handleDeleteEvent(id: string) {
  if (!confirm(t('metrics.confirmDelete'))) return;
  hrtPackage.value = {
    ...hrtPackage.value,
    events: hrtPackage.value.events.filter(e => e.id !== id),
  };
}

function handleClearAll() {
  // 投薬記録・採血記録をすべて消去 (言語/テーマ設定は別キーなので保持される)
  if (!confirm(t('nav.confirmClear'))) return;
  hrtPackage.value = emptyPackage();
}

function handleLoadExample() {
  demo.value = JSON.parse(JSON.stringify(DEFAULT_HRT_DATA));
  selectTab('home');
}

function handleImportPackage(pkg: FullHRTJson) {
  importRecords(pkg);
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
      <div v-if="demo" class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">
        {{ t('misc.demoMode') }}
        <button class="font-bold underline" @click="demo = null">{{ t('misc.exitDemo') }}</button>
      </div>
      <div v-else-if="status === 'unsaved' || status === 'loadFailed'" role="alert"
           class="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-100 p-3 text-sm text-red-950">
        {{ t(status === 'unsaved' ? 'misc.unsaved' : 'misc.loadFailed') }}
        <button v-if="status === 'unsaved'" class="underline" @click="save()">{{ t('misc.retry') }}</button>
        <pre v-if="loadError" class="w-full max-h-24 overflow-auto text-xs">{{ loadError }}</pre>
        <button v-if="loadError" class="underline" @click="openImportExport('import')">{{ t('nav.import') }}</button>
        <button v-if="unreadable !== null" class="underline" @click="downloadOriginal">{{ t('misc.original') }}</button>
        <button class="underline" @click="openImportExport('export')">{{ t('nav.export') }}</button>
      </div>
      <details v-else-if="repairs.length" class="mb-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-100">
        <summary class="cursor-pointer">{{ t('misc.recovered', { n: repairs.length }) }}</summary>
        <pre class="my-2 max-h-32 overflow-auto text-xs">{{ repairs.join('\n') }}</pre>
        <button class="underline" @click="openImportExport('export')">{{ t('nav.export') }}</button>
      </details>
      <p v-else-if="status === 'saved'" role="status" class="mb-2 text-right text-xs text-slate-500 dark:text-slate-400">{{ t('misc.saved') }}</p>
      <!-- ホーム: 現在値 + グラフ。グラフは v-show で保持し、タブ切替で再描画コストを払わない -->
      <div v-show="activeTab === 'home'" class="space-y-4 sm:space-y-5">
        <MetricsCards :simulator="simulator" />
        <PkChart
          :simulator="simulator"
          :labs="labs"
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
        @copy="handleCopyEvent"
        @delete="handleDeleteEvent"
        @load-example="handleLoadExample"
      />

      <LabPanel
        v-if="activeTab === 'labs'"
        :simulator="simulator"
        :labs="labs"
        :calibration="calibration"
        @add="handleAddLab"
        @delete="handleDeleteLab"
        @update:calibration="handleUpdateCalibration"
      />

      <SettingsPanel
        v-if="activeTab === 'settings'"
        :dark-mode="isDark"
        :demo="!!demo"
        :event-count="hrtPackage.events.length"
        :lab-count="labs.length"
        @set-dark="setDark"
        @open-import="openImportExport('import')"
        @open-export="openImportExport('export')"
        @load-example="handleLoadExample"
        @clear-all="handleClearAll"
      />
    </main>

    <div v-if="undo" role="status" class="fixed z-40 bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 w-max max-w-[95vw] flex items-center gap-3 rounded-2xl px-4 py-2 text-sm bg-slate-900 text-white shadow-lg border border-slate-700">
      {{ undo.message }}
      <button class="font-bold text-pink-300 py-2 shrink-0" @click="undoSave">{{ t('entry.undo') }}</button>
      <button class="p-2" :aria-label="t('entry.close')" @click="undo = null">×</button>
    </div>

    <EventModal
      v-if="isAddModalOpen"
      :copy-event="copyingEvent"
      :favorites="hrtPackage.settings?.doseFavorites ?? []"
      :storage-error="!demo && (status === 'unsaved' || status === 'loadFailed')"
      @favorites="updateFavorites"
      :edit-event="editingEvent"
      :existing-events="hrtPackage.events"
      @close="isAddModalOpen = false"
      @save="handleSaveEvent"
    />

    <ImportExportModal
      :is-open="isImportExportOpen"
      :initial-tab="importExportTab"
      :current-package="hrtPackage"
      :recovering="!demo && !!loadError"
      :demo="!!demo"
      @load-example="handleLoadExample"
      @close="isImportExportOpen = false"
      @import="handleImportPackage"
    />
  </div>
</template>
