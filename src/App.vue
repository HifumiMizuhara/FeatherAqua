<script setup lang="ts">
import { ref, shallowRef, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { DoseEvent, FullHRTJson, GelProduct, LabResult, Routine, SymptomLog } from './types';
import { DEFAULT_PATCH_WEAR_HOURS, makeEvent, template, type Entry } from './data/doseEntry';
import { useRecords, emptyPackage, STORAGE_KEY } from './data/records';
import { createSimulator, readCalibrationSettings, writeCalibrationSettings, type CalibrationSettings } from './pk/factory';
import { exportPackageJson } from './data/exporters';
import { useTheme } from './composables/useTheme';
import { markBackupDone, useBackup } from './composables/useBackup';
import { useNow } from './composables/useNow';
import { getActiveRoutinesStatus, upcomingSlots, type NextDueInfo } from './composables/useRoutines';
import { fireLocalNotification } from './composables/useNotifications';
import { askConfirm } from './composables/useConfirm';
import { findPatchRemoval, getPatchInstanceId, normalizeRoute } from './pk/pk_model';
import LabPanel from './components/LabPanel.vue';
import Header from './components/Header.vue';
import MetricsCards from './components/MetricsCards.vue';
import ActivePatchesCard from './components/ActivePatchesCard.vue';
import RoutineCard from './components/RoutineCard.vue';
import WhatIfPanel from './components/WhatIfPanel.vue';
import PkChart from './components/PkChart.vue';
import EventTable from './components/EventTable.vue';
import SymptomLogPanel from './components/SymptomLogPanel.vue';
import EventModal from './components/EventModal.vue';
import ImportExportModal from './components/ImportExportModal.vue';
import ReportModal from './components/ReportModal.vue';
import RoutineManagerModal from './components/RoutineManagerModal.vue';
import GelProductsModal from './components/GelProductsModal.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import ConfirmDialog from './components/ConfirmDialog.vue';
import { LineChart, Pill, FlaskConical, Settings2, Download } from 'lucide-vue-next';
import type { TabDef } from './components/Header.vue';
import { t, locale } from './i18n';

const { themePref, systemDark, isDark, setThemePref, toggleTheme } = useTheme();
const { daysSinceBackup, shouldRemind, dismissBackupReminder } = useBackup();
const nowMs = useNow();

const {
  current: hrtPackage,
  status,
  save,
  unreadable,
  repairs,
  loadError,
  syncNotice,
  lastSavedAt,
  importRecords,
  syncFromStorage,
} = useRecords();

const labs = computed<LabResult[]>(() => hrtPackage.value.labResults ?? []);
const routines = computed<Routine[]>(() => (hrtPackage.value.settings?.routines ?? []) as Routine[]);
const customGelProducts = computed<GelProduct[]>(() => hrtPackage.value.gelProducts ?? []);
const symptomLogs = computed<SymptomLog[]>(() => hrtPackage.value.symptomLogs ?? []);
const calibration = computed<CalibrationSettings>(() => readCalibrationSettings(hrtPackage.value.settings));
const simulator = computed(() => createSimulator(hrtPackage.value.events, labs.value, calibration.value));

// What-if hypothetical overlay state
const virtualEvents = shallowRef<DoseEvent[] | null>(null);
const whatIfSimulator = computed(() =>
  virtualEvents.value ? createSimulator(virtualEvents.value, labs.value, calibration.value) : null
);
const chartTarget = ref({ min: 100, max: 200, forecastHours: 48, chartHours: 48 });

// Forecast with the upcoming routine doses. The key only changes when a slot does, not on every clock tick.
const scheduleKey = computed(() => {
  const nowH = nowMs.value / 3600000;
  const untilH = nowH + Math.max(chartTarget.value.forecastHours, chartTarget.value.chartHours);
  return JSON.stringify(upcomingSlots(routines.value, hrtPackage.value.events, nowH, untilH));
});
const scheduledEvents = computed<DoseEvent[]>(() => {
  const slots = JSON.parse(scheduleKey.value) as ReturnType<typeof upcomingSlots>;
  const events = hrtPackage.value.events;
  const weight = events[events.length - 1]?.weightKG ?? 60;
  return slots.flatMap(({ routineId, timeH }) =>
    (routines.value.find((r) => r.id === routineId)?.entries ?? []).map((e) => makeEvent(e, timeH, weight))
  );
});
const scheduleSimulator = computed(() =>
  scheduledEvents.value.length
    ? createSimulator([...hrtPackage.value.events, ...scheduledEvents.value], labs.value, calibration.value)
    : null
);

const showBackupBanner = computed(() => {
  const total = hrtPackage.value.events.length + labs.value.length;
  return shouldRemind(total);
});

const backupBannerText = computed(() =>
  daysSinceBackup.value === null
    ? t('backup.remindNever')
    : t('backup.remindDays', { n: daysSinceBackup.value })
);

// Check local reminders for due routines & patches while tab is open
watch(nowMs, (ms) => {
  const nowH = ms / 3600000;
  for (const info of getActiveRoutinesStatus(routines.value, hrtPackage.value.events, nowH)) {
    if (info.isOverdue || info.diffHours <= 0.1) {
      fireLocalNotification(
        `rt-${info.routine.id}-${Math.floor(info.dueTimeH)}`,
        'FeatherAqua',
        t('routine.notifBody', { name: info.routine.label || t('nav.record') })
      );
    }
  }
  for (const ev of hrtPackage.value.events) {
    if (normalizeRoute(ev.route) !== 'patchApply' || ev.timeH > nowH) continue;
    const rem = findPatchRemoval(ev, hrtPackage.value.events);
    if (rem && rem.timeH <= nowH) continue;
    const wearH = Number(ev.extras?.plannedWearHours) > 0 ? Number(ev.extras?.plannedWearHours) : DEFAULT_PATCH_WEAR_HOURS;
    if (nowH >= ev.timeH + wearH) {
      fireLocalNotification(
        `patch-${ev.id}`,
        'FeatherAqua',
        t('patch.notifDue', { h: wearH })
      );
    }
  }
});

// Transient "Saved" flash
const showSavedFlash = ref(false);
let savedFlashTimer: ReturnType<typeof setTimeout> | undefined;
watch(lastSavedAt, (val) => {
  if (!val) return;
  showSavedFlash.value = true;
  clearTimeout(savedFlashTimer);
  savedFlashTimer = setTimeout(() => { showSavedFlash.value = false; }, 2500);
});

function downloadOriginal() {
  if (unreadable === null) return;
  const url = URL.createObjectURL(new Blob([unreadable], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'featheraqua-recovery.json';
  a.click();
  URL.revokeObjectURL(url);
}

// ---- Labs handlers ----
function handleAddLab(lab: LabResult) {
  hrtPackage.value = {
    ...hrtPackage.value,
    labResults: [...(hrtPackage.value.labResults ?? []), lab],
  };
}

function handleUpdateLab(updated: LabResult) {
  hrtPackage.value = {
    ...hrtPackage.value,
    labResults: (hrtPackage.value.labResults ?? []).map((l: LabResult) => (l.id === updated.id ? updated : l)),
  };
}

function handleToggleExcludeLab(id: string) {
  hrtPackage.value = {
    ...hrtPackage.value,
    labResults: (hrtPackage.value.labResults ?? []).map((l: LabResult) =>
      l.id === id ? { ...l, excluded: !l.excluded } : l
    ),
  };
}

function handleDeleteLab(id: string) {
  const before = hrtPackage.value;
  const after = {
    ...before,
    labResults: (before.labResults ?? []).filter((l: LabResult) => l.id !== id),
  };
  hrtPackage.value = after;
  showUndo(before, after, t('lab.deleted'));
}

function handleUpdateCalibration(c: CalibrationSettings) {
  hrtPackage.value = {
    ...hrtPackage.value,
    settings: writeCalibrationSettings(hrtPackage.value.settings, c),
  };
}

// ---- Routines / Gel Products / Symptoms handlers ----
function handleUpdateRoutines(next: Routine[]) {
  hrtPackage.value = {
    ...hrtPackage.value,
    settings: { ...(hrtPackage.value.settings ?? {}), routines: next },
  };
}

function handleLogRoutine(info: NextDueInfo, atScheduledTime: boolean) {
  const before = hrtPackage.value;
  const timeH = atScheduledTime ? info.dueTimeH : Date.now() / 3600000;
  const past = before.events.filter((e) => e.timeH <= timeH).sort((a, b) => b.timeH - a.timeH);
  const weight = past[0]?.weightKG ?? 60;
  const link = { routineId: info.routine.id, routineSlotH: info.dueTimeH };
  const added = info.routine.entries.map((r) => makeEvent({ ...r, extras: { ...r.extras, ...link } }, timeH, weight));
  const after = {
    ...before,
    events: [...before.events, ...added].sort((a, b) => a.timeH - b.timeH),
  };
  hrtPackage.value = after;
  showUndo(before, after, t('entry.saved', { n: added.length }));
}

function handleSkipRoutine(info: NextDueInfo) {
  const before = hrtPackage.value;
  handleUpdateRoutines(routines.value.map((r) =>
    r.id === info.routine.id ? { ...r, skippedThroughH: info.dueTimeH } : r
  ));
  showUndo(before, hrtPackage.value, t('routine.skipped'));
}

function handleUpdateGelProducts(next: GelProduct[]) {
  hrtPackage.value = {
    ...hrtPackage.value,
    gelProducts: next,
  };
}

function handleAddSymptom(log: SymptomLog) {
  hrtPackage.value = {
    ...hrtPackage.value,
    symptomLogs: [...(hrtPackage.value.symptomLogs ?? []), log],
  };
}

function handleUpdateSymptom(log: SymptomLog) {
  hrtPackage.value = {
    ...hrtPackage.value,
    symptomLogs: symptomLogs.value.map((s) => (s.id === log.id ? log : s)),
  };
}

function handleDeleteSymptom(id: string) {
  const before = hrtPackage.value;
  const after = {
    ...before,
    symptomLogs: (before.symptomLogs ?? []).filter((s) => s.id !== id),
  };
  hrtPackage.value = after;
  showUndo(before, after, t('events.deleted'));
}

function handleApplyWhatIfPlanned(planned: DoseEvent[]) {
  const before = hrtPackage.value;
  const after = {
    ...before,
    events: [...before.events, ...planned].sort((a, b) => a.timeH - b.timeH),
  };
  hrtPackage.value = after;
  showUndo(before, after, t('entry.planned', { n: planned.length }));
}

// ---- Tabs (synced with URL hash) ----
type TabId = 'home' | 'doses' | 'labs' | 'settings';
const TAB_IDS: TabId[] = ['home', 'doses', 'labs', 'settings'];

function tabFromHash(): TabId {
  const h = window.location.hash.replace(/^#\/?/, '') as TabId;
  return TAB_IDS.includes(h) ? h : 'home';
}

const activeTab = ref<TabId>(tabFromHash());
const tableRoutePreset = ref<string>('all');
const pkChartRef = ref<InstanceType<typeof PkChart> | null>(null);
const eventTableRef = ref<InstanceType<typeof EventTable> | null>(null);

function selectTab(id: string, opts?: { routeFilter?: string }) {
  if (!TAB_IDS.includes(id as TabId)) return;
  if (opts?.routeFilter) tableRoutePreset.value = opts.routeFilter;
  else if (id === 'doses' && activeTab.value !== 'doses') tableRoutePreset.value = 'all';
  if (activeTab.value !== id) {
    activeTab.value = id as TabId;
    const base = window.location.pathname + window.location.search;
    history.pushState(null, '', id === 'home' ? base : `${base}#${id}`);
  }
  window.scrollTo({ top: 0 });
}

function onPopState() {
  activeTab.value = tabFromHash();
}

function onStorage(e: StorageEvent) {
  if (e.key === STORAGE_KEY || e.key === null) {
    syncFromStorage(e.newValue);
  }
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (status.value === 'unsaved') {
    e.preventDefault();
    e.returnValue = '';
  }
}

function onGlobalKeydown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  if (document.querySelector('dialog[open]')) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) {
    return;
  }
  if (e.key === 'n' || e.key === 'N') {
    e.preventDefault();
    handleOpenAdd();
  } else if (e.key === '1') {
    selectTab('home');
  } else if (e.key === '2') {
    selectTab('doses');
  } else if (e.key === '3') {
    selectTab('labs');
  } else if (e.key === '4') {
    selectTab('settings');
  } else if (e.key === '/') {
    e.preventDefault();
    selectTab('doses');
    nextTick(() => eventTableRef.value?.focusSearch());
  }
}

onMounted(() => {
  window.addEventListener('popstate', onPopState);
  window.addEventListener('storage', onStorage);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('keydown', onGlobalKeydown);
});

onUnmounted(() => {
  window.removeEventListener('popstate', onPopState);
  window.removeEventListener('storage', onStorage);
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('keydown', onGlobalKeydown);
  clearTimeout(toastTimer);
  clearTimeout(savedFlashTimer);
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
const initialModalDraft = shallowRef<Entry[] | null>(null);
const isImportExportOpen = ref<boolean>(false);
const importExportTab = ref<'import' | 'export'>('import');
const isReportOpen = ref<boolean>(false);
const reportChartUrl = ref<string | null>(null);
const isRoutinesOpen = ref<boolean>(false);
const isGelProductsOpen = ref<boolean>(false);

function openImportExport(tab: 'import' | 'export') {
  importExportTab.value = tab;
  isImportExportOpen.value = true;
}

function openReport() {
  reportChartUrl.value = pkChartRef.value?.getDataUrl() ?? null;
  isReportOpen.value = true;
}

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
  initialModalDraft.value = null;
  isAddModalOpen.value = true;
}

function handleEditEvent(ev: DoseEvent) {
  copyingEvent.value = null;
  editingEvent.value = ev;
  initialModalDraft.value = null;
  isAddModalOpen.value = true;
}

function handleCopyEvent(ev: DoseEvent) {
  handleOpenAdd();
  copyingEvent.value = ev;
}

function handleRemovePatch(patch: DoseEvent) {
  handleOpenAdd();
  initialModalDraft.value = [
    {
      route: 'patchRemove',
      ester: 'E2',
      doseMG: 0,
      extras: { patchRemovalFor: getPatchInstanceId(patch) },
    },
  ];
}

function handleExchangePatch(patch: DoseEvent) {
  handleOpenAdd();
  const nextPatch = template(patch);
  if (nextPatch.extras.plannedWearHours === undefined) {
    nextPatch.extras.plannedWearHours = DEFAULT_PATCH_WEAR_HOURS;
  }
  initialModalDraft.value = [
    {
      route: 'patchRemove',
      ester: 'E2',
      doseMG: 0,
      extras: { patchRemovalFor: getPatchInstanceId(patch) },
    },
    nextPatch,
  ];
}

function handleTakeNow(ev: DoseEvent) {
  const before = hrtPackage.value;
  const nowH = Date.now() / 3600000;
  const updated = before.events
    .map((e) => (e.id === ev.id ? { ...e, timeH: nowH } : e))
    .sort((a, b) => a.timeH - b.timeH);
  const after = { ...before, events: updated };
  hrtPackage.value = after;
  showUndo(before, after, t('entry.takenNowDone'));
}

function updateFavorites(doseFavorites: Entry[][]) {
  const data = hrtPackage.value;
  hrtPackage.value = { ...data, settings: { ...data.settings, doseFavorites } };
}

// ---- Undo toast ----
const undo = shallowRef<{ before: FullHRTJson; after: FullHRTJson; message: string } | null>(null);
const toastHovered = ref(false);
const toastFocused = ref(false);
const toastPopoverRef = ref<HTMLElement | null>(null);
const liveAnnouncement = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let applyingUndo = false;
let priorFocusEl: HTMLElement | null = null;

const anyModalOpen = computed(
  () =>
    isAddModalOpen.value ||
    isImportExportOpen.value ||
    isReportOpen.value ||
    isRoutinesOpen.value ||
    isGelProductsOpen.value
);
const toastVisible = computed(() => Boolean(undo.value && !anyModalOpen.value));

function announceToast(message: string) {
  const doc = document as Document & { ariaNotify?: (text: string, opts?: { priority?: string }) => void };
  if (typeof doc.ariaNotify === 'function') {
    doc.ariaNotify(message, { priority: 'normal' });
  } else {
    liveAnnouncement.value = '';
    nextTick(() => {
      liveAnnouncement.value = message;
    });
  }
}

function scheduleToastDismiss() {
  clearTimeout(toastTimer);
  if (!undo.value || toastHovered.value || toastFocused.value) return;
  toastTimer = setTimeout(() => { undo.value = null; }, 10000);
}

watch([toastHovered, toastFocused], () => scheduleToastDismiss());

watch(
  toastVisible,
  async (show) => {
    await nextTick();
    const el = toastPopoverRef.value;
    if (!el || !('showPopover' in el)) return;
    try {
      if (show && !el.matches(':popover-open')) el.showPopover();
      else if (!show && el.matches(':popover-open')) el.hidePopover();
    } catch {
      // Ignore invalid state if popover API is unavailable or element disconnected
    }
  },
  { immediate: true }
);

watch(
  () => hrtPackage.value,
  (pkg) => {
    if (!applyingUndo && undo.value && undo.value.after !== pkg) {
      undo.value = null;
    }
  },
  { flush: 'sync' }
);

function showUndo(before: FullHRTJson, after: FullHRTJson, message: string) {
  if (document.activeElement instanceof HTMLElement) {
    priorFocusEl = document.activeElement;
  }
  undo.value = { before, after, message };
  announceToast(message);
  scheduleToastDismiss();
}

function dismissUndo(restoreFocus = false) {
  const shouldRestore = restoreFocus && toastPopoverRef.value?.contains(document.activeElement);
  undo.value = null;
  clearTimeout(toastTimer);
  if (shouldRestore && priorFocusEl?.isConnected) {
    nextTick(() => priorFocusEl?.focus({ preventScroll: true }));
  }
}

function handleSaveEvent(batch: DoseEvent[]) {
  if (!isAddModalOpen.value || batch.length === 0) return;
  const before = hrtPackage.value;
  const afterEvents = [...before.events.filter(e => e.id !== editingEvent.value?.id), ...batch].sort((a, b) => a.timeH - b.timeH);
  const after = { ...before, events: afterEvents };
  hrtPackage.value = after;
  const messageKey = status.value !== 'saved'
    ? 'entry.temp'
    : batch[0].timeH > Date.now() / 3600000
      ? 'entry.planned'
      : editingEvent.value ? 'entry.changed' : 'entry.saved';
  showUndo(before, after, t(messageKey, { n: batch.length }));
  isAddModalOpen.value = false;
  editingEvent.value = copyingEvent.value = null;
  initialModalDraft.value = null;
}

function undoSave() {
  if (!undo.value || undo.value.after !== hrtPackage.value) return;
  const shouldRestore = toastPopoverRef.value?.contains(document.activeElement);
  applyingUndo = true;
  hrtPackage.value = undo.value.before;
  applyingUndo = false;
  undo.value = null;
  clearTimeout(toastTimer);
  if (shouldRestore && priorFocusEl?.isConnected) {
    nextTick(() => priorFocusEl?.focus({ preventScroll: true }));
  }
}

async function handleDeleteEvent(id: string) {
  const ok = await askConfirm({
    message: t('metrics.confirmDelete'),
    confirmLabel: t('events.delete'),
    destructive: true,
  });
  if (!ok) return;
  const before = hrtPackage.value;
  const after = {
    ...before,
    events: before.events.filter(e => e.id !== id),
  };
  hrtPackage.value = after;
  showUndo(before, after, t('events.deleted'));
}

const canClear = computed(() =>
  Boolean(
    hrtPackage.value.events.length || labs.value.length || symptomLogs.value.length || customGelProducts.value.length ||
    Object.keys(hrtPackage.value.settings ?? {}).length
  )
);

async function handleClearAll() {
  const ok = await askConfirm({
    message: t('nav.confirmClear', {
      events: hrtPackage.value.events.length,
      labs: labs.value.length,
      symptoms: symptomLogs.value.length,
      routines: routines.value.length,
      favorites: hrtPackage.value.settings?.doseFavorites?.length ?? 0,
      gels: customGelProducts.value.length,
    }),
    confirmLabel: t('nav.clear'),
    destructive: true,
    extra: {
      label: t('nav.backupFirst'),
      run: () => {
        exportPackageJson(hrtPackage.value);
        markBackupDone();
      },
    },
  });
  if (!ok) return;
  const before = hrtPackage.value;
  const after = emptyPackage();
  hrtPackage.value = after;
  showUndo(before, after, t('nav.cleared'));
}

function handleImportPackage(pkg: FullHRTJson) {
  const before = hrtPackage.value;
  const recovering = status.value === 'loadFailed';
  importRecords(pkg);
  selectTab('home');
  // After a failed load there is no earlier state worth returning to.
  if (!recovering) showUndo(before, hrtPackage.value, t('misc.imported'));
}

const calibrationLabel = computed(() =>
  calibration.value.enabled
    ? `${calibration.value.model.toUpperCase()} (${calibration.value.mode})`
    : t('lab.disabled', { n: labs.value.length })
);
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
      <div
        v-if="status === 'unsaved' || status === 'loadFailed'"
        role="alert"
        class="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-900 p-3 text-sm text-red-950 dark:text-red-100"
      >
        {{ t(status === 'unsaved' ? 'misc.unsaved' : 'misc.loadFailed') }}
        <button v-if="status === 'unsaved'" type="button" class="font-semibold underline" @click="save()">{{ t('misc.retry') }}</button>
        <pre v-if="loadError" class="w-full max-h-24 overflow-auto text-xs">{{ loadError }}</pre>
        <button v-if="loadError" type="button" class="font-semibold underline" @click="openImportExport('import')">{{ t('nav.import') }}</button>
        <button v-if="unreadable !== null" type="button" class="font-semibold underline" @click="downloadOriginal">{{ t('misc.original') }}</button>
        <button type="button" class="font-semibold underline" @click="openImportExport('export')">{{ t('nav.export') }}</button>
      </div>
      <div
        v-else-if="syncNotice"
        role="status"
        class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs border"
        :class="syncNotice === 'conflict'
          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-100'
          : 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-900 text-sky-900 dark:text-sky-100'"
      >
        <span>{{ t(syncNotice === 'conflict' ? 'misc.syncConflict' : 'misc.syncedFromTab') }}</span>
        <button type="button" class="font-semibold underline" @click="syncNotice = null">{{ t('entry.close') }}</button>
      </div>
      <details v-else-if="repairs.length" class="mb-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 border border-sky-200 dark:bg-sky-950/60 dark:border-sky-900 dark:text-sky-100">
        <summary class="cursor-pointer">{{ t('misc.recovered', { n: repairs.length }) }}</summary>
        <pre class="my-2 max-h-32 overflow-auto text-xs">{{ repairs.join('\n') }}</pre>
        <button type="button" class="font-semibold underline" @click="openImportExport('export')">{{ t('nav.export') }}</button>
      </details>

      <!-- Backup reminder banner -->
      <div
        v-if="activeTab === 'home' && showBackupBanner && status === 'saved'"
        class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 text-amber-900 dark:text-amber-200"
      >
        <span>{{ backupBannerText }}</span>
        <div class="flex items-center gap-3">
          <button type="button" class="inline-flex items-center gap-1 font-bold underline" @click="openImportExport('export')">
            <Download class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('nav.export') }}
          </button>
          <button type="button" class="opacity-75 hover:opacity-100" @click="dismissBackupReminder">{{ t('backup.later') }}</button>
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        class="fixed top-16 right-4 z-20 pointer-events-none px-2.5 py-1 rounded-lg bg-white/95 dark:bg-slate-800/95 border border-slate-200 dark:border-slate-700 shadow-sm text-xs font-medium text-slate-600 dark:text-slate-300 transition-all duration-200"
        :class="showSavedFlash && status === 'saved' ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'"
      >{{ showSavedFlash && status === 'saved' ? t('misc.saved') : '' }}</p>

      <!-- Home -->
      <div v-show="activeTab === 'home'" class="space-y-4 sm:space-y-5">
        <MetricsCards
          :simulator="simulator"
          @open-labs="selectTab('labs')"
        />
        <div
          v-if="hrtPackage.events.length > 0 || routines.length > 0"
          class="grid items-start gap-4 sm:gap-5 lg:grid-cols-2 [&>*:only-child]:col-span-full"
        >
          <RoutineCard
            :routines="routines"
            :events="hrtPackage.events"
            @log-routine="handleLogRoutine"
            @skip-routine="handleSkipRoutine"
            @manage="isRoutinesOpen = true"
          />
          <ActivePatchesCard
            :events="hrtPackage.events"
            @remove-patch="handleRemovePatch"
            @exchange-patch="handleExchangePatch"
          />
        </div>
        <PkChart
          ref="pkChartRef"
          :simulator="simulator"
          :what-if-simulator="whatIfSimulator"
          :schedule-simulator="scheduleSimulator"
          :labs="labs"
          :dark-mode="isDark"
          @open-add="handleOpenAdd"
          @open-import="openImportExport('import')"
          @edit-event="handleEditEvent"
          @target-change="chartTarget = $event"
        />
        <WhatIfPanel
          v-if="hrtPackage.events.length > 0"
          :events="hrtPackage.events"
          :scheduled-events="scheduledEvents"
          :labs="labs"
          :calibration="calibration"
          :target-min-pg="chartTarget.min"
          :target-max-pg="chartTarget.max"
          :forecast-hours="chartTarget.forecastHours"
          @update:virtual-events="virtualEvents = $event"
          @apply-planned="handleApplyWhatIfPlanned"
        />
      </div>

      <!-- Doses & Symptom log -->
      <EventTable
        v-if="activeTab === 'doses'"
        ref="eventTableRef"
        :events="hrtPackage.events"
        :initial-route-filter="tableRoutePreset"
        @add="handleOpenAdd"
        @edit="handleEditEvent"
        @copy="handleCopyEvent"
        @remove-patch="handleRemovePatch"
        @take-now="handleTakeNow"
        @delete="handleDeleteEvent"
      />
      <KeepAlive>
        <SymptomLogPanel
          v-if="activeTab === 'doses'"
          class="mt-4"
          :logs="symptomLogs"
          :simulator="simulator"
          @add="handleAddSymptom"
          @update="handleUpdateSymptom"
          @delete="handleDeleteSymptom"
        />
      </KeepAlive>

      <!-- Labs -->
      <KeepAlive>
        <LabPanel
          v-if="activeTab === 'labs'"
          :simulator="simulator"
          :labs="labs"
          :calibration="calibration"
          :dark-mode="isDark"
          @add="handleAddLab"
          @update="handleUpdateLab"
          @toggle-exclude="handleToggleExcludeLab"
          @delete="handleDeleteLab"
          @update:calibration="handleUpdateCalibration"
        />
      </KeepAlive>

      <!-- Settings -->
      <SettingsPanel
        v-if="activeTab === 'settings'"
        :theme-pref="themePref"
        :system-dark="systemDark"
        :event-count="hrtPackage.events.length"
        :lab-count="labs.length"
        :routine-count="routines.length"
        :custom-gel-count="customGelProducts.length"
        :can-clear="canClear"
        @set-theme="setThemePref"
        @open-import="openImportExport('import')"
        @open-export="openImportExport('export')"
        @open-routines="isRoutinesOpen = true"
        @open-gel-products="isGelProductsOpen = true"
        @open-report="openReport"
        @clear-all="handleClearAll"
      />
    </main>

    <!-- Undo notification region (Top-Layer manual popover + ariaNotify / live fallback) -->
    <div role="region" :aria-label="t('nav.notifications')">
      <div class="sr-only" aria-live="polite" aria-atomic="true">{{ liveAnnouncement }}</div>
      <div
        ref="toastPopoverRef"
        popover="manual"
        class="toast-popover fixed inset-auto inset-x-0 bottom-24 md:bottom-6 w-max max-w-[95vw]"
        @pointerenter="toastHovered = true"
        @pointerleave="toastHovered = false"
        @focusin="toastFocused = true"
        @focusout="toastFocused = false"
      >
        <div
          v-if="toastVisible && undo"
          class="flex items-center gap-3 rounded-2xl px-4 py-2 text-sm bg-slate-900 dark:bg-slate-800 text-white shadow-xl border border-slate-700"
        >
          <span>{{ undo.message }}</span>
          <button
            type="button"
            class="font-bold text-pink-300 py-2 min-h-10 shrink-0 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-400 rounded"
            @click="undoSave"
          >{{ t('entry.undo') }}</button>
          <button
            type="button"
            class="w-9 h-9 grid place-items-center rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-400"
            :aria-label="t('entry.close')"
            @click="dismissUndo(true)"
          >×</button>
        </div>
      </div>
    </div>

    <EventModal
      v-if="isAddModalOpen"
      :copy-event="copyingEvent"
      :initial-draft="initialModalDraft"
      :favorites="hrtPackage.settings?.doseFavorites ?? []"
      :gel-products="customGelProducts"
      :storage-error="status === 'unsaved' || status === 'loadFailed'"
      @favorites="updateFavorites"
      :edit-event="editingEvent"
      :existing-events="hrtPackage.events"
      @close="isAddModalOpen = false; initialModalDraft = null"
      @save="handleSaveEvent"
    />

    <ImportExportModal
      :is-open="isImportExportOpen"
      :initial-tab="importExportTab"
      :current-package="hrtPackage"
      :recovering="!!loadError"
      @close="isImportExportOpen = false"
      @import="handleImportPackage"
      @open-report="openReport"
    />

    <ReportModal
      :is-open="isReportOpen"
      :events="hrtPackage.events"
      :labs="labs"
      :simulator="simulator"
      :chart-image-url="reportChartUrl"
      :calibration-label="calibrationLabel"
      @close="isReportOpen = false"
    />

    <RoutineManagerModal
      :is-open="isRoutinesOpen"
      :routines="routines"
      :events="hrtPackage.events"
      @close="isRoutinesOpen = false"
      @update="handleUpdateRoutines"
    />

    <GelProductsModal
      :is-open="isGelProductsOpen"
      :products="customGelProducts"
      @close="isGelProductsOpen = false"
      @update="handleUpdateGelProducts"
    />

    <ConfirmDialog />
  </div>
</template>
