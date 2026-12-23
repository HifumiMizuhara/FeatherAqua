<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { DoseEvent } from '../types';
import { normalizeRoute, getPatchInstanceId, findPatchRemoval, isScrotalEvent } from '../pk/pk_model';
import { useNow } from '../composables/useNow';
import { DEFAULT_PATCH_WEAR_HOURS } from '../data/doseEntry';
import { formatTimeH, ROUTE_LABELS, ESTER_LABELS } from '../utils/formatters';
import { durations } from '../utils/entryLabels';
import { t } from '../i18n';
import {
  CopyPlus,
  Trash2,
  Edit2,
  Plus,
  Search,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  X,
  CheckCircle2,
  Unplug,
  SlidersHorizontal,
} from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
  initialRouteFilter?: string;
}>();

const emit = defineEmits<{
  (e: 'add'): void;
  (e: 'copy', event: DoseEvent): void;
  (e: 'edit', event: DoseEvent): void;
  (e: 'delete', id: string): void;
  (e: 'removePatch', patch: DoseEvent): void;
  (e: 'takeNow', event: DoseEvent): void;
}>();

const searchInput = ref<HTMLInputElement | null>(null);
function focusSearch() {
  searchInput.value?.focus();
  searchInput.value?.select();
}
defineExpose({ focusSearch });

const nowMs = useNow();
const nowH = computed(() => nowMs.value / 3600000);

const ROUTE_OPTIONS = ['all', 'sublingual', 'oral', 'patchApply', 'patchRemove', 'gel', 'injection'] as const;

const filterRoute = ref<string>(props.initialRouteFilter || 'all');
const filterCompound = ref<'all' | 'E2' | 'CPA'>('all');
const searchQuery = ref<string>('');
const sortOrder = ref<'desc' | 'asc'>('desc');
const currentPage = ref<number>(1);
const pageSize = 15;

watch(
  () => props.initialRouteFilter,
  (v) => {
    if (v) {
      filterRoute.value = v;
      currentPage.value = 1;
    }
  }
);

const hasCpa = computed(() => props.events.some((e) => e.ester === 'CPA'));
const hasActiveFilters = computed(
  () => filterRoute.value !== 'all' || filterCompound.value !== 'all' || searchQuery.value.trim() !== ''
);

function resetFilters() {
  filterRoute.value = 'all';
  filterCompound.value = 'all';
  searchQuery.value = '';
  currentPage.value = 1;
}

function getPatchRemovalForEvent(ev: DoseEvent): DoseEvent | null {
  if (normalizeRoute(ev.route) !== 'patchApply') return null;
  return findPatchRemoval(ev, props.events);
}

function isActivePatch(ev: DoseEvent): boolean {
  if (normalizeRoute(ev.route) !== 'patchApply' || ev.timeH > nowH.value) return false;
  const removal = getPatchRemovalForEvent(ev);
  return !removal || removal.timeH > nowH.value;
}

function findAppliedPatchForRemoval(rem: DoseEvent): DoseEvent | null {
  const targetId = rem.extras?.patchRemovalFor;
  if (targetId != null) {
    return (
      props.events.find(
        (e) => normalizeRoute(e.route) === 'patchApply' && getPatchInstanceId(e) === String(targetId)
      ) ?? null
    );
  }
  return (
    props.events.find(
      (e) => normalizeRoute(e.route) === 'patchApply' && findPatchRemoval(e, props.events)?.id === rem.id
    ) ?? null
  );
}

function formatElapsed(startH: number, endH: number): string {
  const minutes = Math.max(0, Math.floor((endH - startH) * 60 + 1e-6));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return t('entry.elapsed', { h, m });
}

function getPrimaryDoseText(ev: DoseEvent): string {
  const normR = normalizeRoute(ev.route);
  if (normR === 'patchRemove') return t('entry.patchRemove');
  if (normR === 'patchApply') {
    const rate = ev.extras?.releaseRateUGPerDay;
    return rate ? `${rate} µg/d` : `${ev.doseMG} mg`;
  }
  return `${ev.doseMG} mg`;
}

function getSecondaryDetailText(ev: DoseEvent): string {
  const normR = normalizeRoute(ev.route);
  if (normR === 'patchApply') {
    const removal = getPatchRemovalForEvent(ev);
    if (removal && removal.timeH > nowH.value) {
      return `${t('entry.patchRemove')} (${t('entry.pending')}) ${formatTimeH(removal.timeH, 'MM-dd HH:mm')}`;
    }
    if (removal) {
      const rate = ev.extras?.releaseRateUGPerDay;
      return rate
        ? t('events.removedRate', { rate, time: formatTimeH(removal.timeH, 'MM-dd HH:mm') })
        : formatTimeH(removal.timeH, 'MM-dd HH:mm');
    }
    if (ev.timeH > nowH.value) return '';
    const wearH = Number(ev.extras?.plannedWearHours) > 0 ? Number(ev.extras?.plannedWearHours) : DEFAULT_PATCH_WEAR_HOURS;
    return `${formatElapsed(ev.timeH, nowH.value)} / ${wearH}h`;
  }
  if (normR === 'patchRemove') {
    const patch = findAppliedPatchForRemoval(ev);
    if (!patch) return '';
    return `${formatTimeH(patch.timeH, 'MM-dd HH:mm')} · ${formatElapsed(patch.timeH, ev.timeH)}`;
  }
  if (normR === 'sublingual') {
    if (ev.extras?.sublingualTheta != null) {
      return `θ=${ev.extras.sublingualTheta}`;
    }
    const tier = ev.extras?.sublingualTier ?? 2;
    const mins = durations[tier] ?? durations[2];
    return t('entry.minutes', { n: mins });
  }
  if (normR === 'gel') {
    const site = ev.extras?.gelSite ?? ev.extras?.site;
    const isScrotal = isScrotalEvent(ev);
    const siteLabel = isScrotal ? t('events.scrotum') : (site === 1 || site === 'thigh' ? t('events.thigh') : t('events.armTorso'));
    const area = ev.extras?.areaCm2 ?? ev.extras?.areaCM2 ?? (isScrotal ? 50 : 750);
    return `${siteLabel}, ${area} cm²`;
  }
  return '';
}

function getSearchableDetails(ev: DoseEvent): string {
  return `${getPrimaryDoseText(ev)} ${getSecondaryDetailText(ev)}`.toLowerCase();
}

const filteredEvents = computed(() => {
  let list = [...props.events];

  if (filterRoute.value !== 'all') {
    list = list.filter((e) => normalizeRoute(e.route) === filterRoute.value);
  }
  if (filterCompound.value === 'CPA') {
    list = list.filter((e) => e.ester === 'CPA');
  } else if (filterCompound.value === 'E2') {
    list = list.filter((e) => e.ester !== 'CPA');
  }

  if (searchQuery.value.trim()) {
    const q = searchQuery.value.trim().toLowerCase();
    list = list.filter((e) => {
      const normR = normalizeRoute(e.route);
      const routeLabel = ROUTE_LABELS[normR]?.label?.toLowerCase() || '';
      const esterInfo = ESTER_LABELS[e.ester];
      const esterName = esterInfo?.name?.toLowerCase() || '';
      const esterFull = esterInfo?.full?.toLowerCase() || '';
      const dateStr = formatTimeH(e.timeH, 'yyyy-MM-dd HH:mm');
      const details = getSearchableDetails(e);
      const noteText = String(e.extras?.note ?? '').toLowerCase();
      return (
        e.ester.toLowerCase().includes(q) ||
        e.route.toLowerCase().includes(q) ||
        normR.toLowerCase().includes(q) ||
        routeLabel.includes(q) ||
        esterName.includes(q) ||
        esterFull.includes(q) ||
        e.id.toLowerCase().includes(q) ||
        dateStr.includes(q) ||
        details.includes(q) ||
        noteText.includes(q) ||
        String(e.doseMG).includes(q)
      );
    });
  }

  list.sort((a, b) => (sortOrder.value === 'desc' ? b.timeH - a.timeH : a.timeH - b.timeH));
  return list;
});

const totalPages = computed(() => Math.max(1, Math.ceil(filteredEvents.value.length / pageSize)));

watch([searchQuery, filterRoute, filterCompound], () => {
  currentPage.value = 1;
});

watch(totalPages, (tp) => {
  if (currentPage.value > tp) currentPage.value = tp;
});

const paginatedEvents = computed(() => {
  const start = (currentPage.value - 1) * pageSize;
  return filteredEvents.value.slice(start, start + pageSize);
});

const pageRangeText = computed(() => {
  const total = filteredEvents.value.length;
  if (total === 0) return '';
  const from = (currentPage.value - 1) * pageSize + 1;
  const to = Math.min(total, currentPage.value * pageSize);
  return t('events.range', { from, to, total });
});

function localDateKey(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const todayKey = computed(() => localDateKey(nowMs.value));
const yesterdayKey = computed(() => localDateKey(nowMs.value - 86400000));
const tomorrowKey = computed(() => localDateKey(nowMs.value + 86400000));

function formatGroupDate(dateKey: string): { main: string; rel: string } {
  const rel =
    dateKey === todayKey.value
      ? t('entry.today')
      : dateKey === yesterdayKey.value
        ? t('entry.yesterday')
        : dateKey === tomorrowKey.value
          ? t('entry.tomorrow')
          : '';
  return { main: dateKey, rel };
}

interface EventGroup {
  dateKey: string;
  label: { main: string; rel: string };
  items: DoseEvent[];
}

const groupedEvents = computed<EventGroup[]>(() => {
  const groups: EventGroup[] = [];
  for (const ev of paginatedEvents.value) {
    const key = formatTimeH(ev.timeH, 'yyyy-MM-dd HH:mm').slice(0, 10);
    const last = groups[groups.length - 1];
    if (last && last.dateKey === key) {
      last.items.push(ev);
    } else {
      groups.push({ dateKey: key, label: formatGroupDate(key), items: [ev] });
    }
  }
  return groups;
});

function toggleSort() {
  sortOrder.value = sortOrder.value === 'desc' ? 'asc' : 'desc';
}

function routeColor(route: string): string {
  return ROUTE_LABELS[normalizeRoute(route)]?.color || '#94a3b8';
}

// ---- Shared row action popover menu (Top-Layer + CSS Anchor Positioning) ----
type PopoverHost = HTMLElement & {
  showPopover(options?: { source?: HTMLElement }): void;
  hidePopover(): void;
};

const actionMenuPopover = ref<PopoverHost | null>(null);
const actionMenuGroup = ref<HTMLElement | null>(null);
const menuEvent = ref<DoseEvent | null>(null);
const menuTriggerId = ref<string | null>(null);
let activeTriggerEl: HTMLButtonElement | null = null;
let openViaKeyboard = false;
let pointerInitiated = false;
let closeActionWasPointer = false;

const supportsFocusGroup = typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
const supportsAnchorPosition =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area', 'block-end');

function menuItems(): HTMLButtonElement[] {
  if (!actionMenuGroup.value) return [];
  return [...actionMenuGroup.value.querySelectorAll<HTMLButtonElement>('button')].filter(
    (btn) => !btn.disabled && btn.getAttribute('aria-disabled') !== 'true'
  );
}

function positionMenuFallback(trigger: HTMLElement, pop: HTMLElement) {
  if (supportsAnchorPosition) return;
  const r = trigger.getBoundingClientRect();
  pop.style.left = '0px';
  pop.style.top = '0px';
  const menuRect = pop.getBoundingClientRect();
  const margin = 8;
  let left = r.right - menuRect.width;
  if (left < margin) left = Math.max(margin, r.left);
  if (left + menuRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - menuRect.width - margin);
  }
  let top = r.bottom + 4;
  if (top + menuRect.height > window.innerHeight - margin) {
    top = Math.max(margin, r.top - menuRect.height - 4);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function isMenuOpen(): boolean {
  const pop = actionMenuPopover.value;
  if (!pop) return false;
  try {
    return pop.matches(':popover-open');
  } catch {
    return false;
  }
}

function closeActionMenu(restoreFocus = false) {
  const pop = actionMenuPopover.value;
  const trigger = activeTriggerEl;
  if (pop && isMenuOpen()) {
    try {
      pop.hidePopover();
    } catch {
      // Ignore invalid state
    }
  }
  if (restoreFocus && trigger?.isConnected) {
    trigger.focus({ preventScroll: true });
  }
}

function onTriggerPointerDown() {
  pointerInitiated = true;
}

function onTriggerKeydown(e: KeyboardEvent, ev: DoseEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    openViaKeyboard = true;
    pointerInitiated = false;
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    const trigger = e.currentTarget as HTMLButtonElement;
    if (menuEvent.value?.id === ev.id && isMenuOpen()) {
      menuItems()[0]?.focus({ preventScroll: true });
    } else {
      openViaKeyboard = true;
      pointerInitiated = false;
      openMenuFor(trigger, ev);
    }
  }
}

function onTriggerClick(e: MouseEvent, ev: DoseEvent) {
  const trigger = e.currentTarget as HTMLButtonElement;
  if (menuEvent.value?.id === ev.id && isMenuOpen()) {
    closeActionMenu(false);
    openViaKeyboard = false;
    pointerInitiated = false;
    return;
  }
  if (!pointerInitiated) {
    openViaKeyboard = true;
  }
  openMenuFor(trigger, ev);
}

async function openMenuFor(trigger: HTMLButtonElement, ev: DoseEvent) {
  const pop = actionMenuPopover.value;
  if (!pop) return;
  if (isMenuOpen()) {
    try {
      pop.hidePopover();
    } catch {
      // Ignore
    }
  }
  menuEvent.value = ev;
  menuTriggerId.value = `event-action-trigger-${ev.id}`;
  activeTriggerEl = trigger;
  await nextTick();
  try {
    pop.showPopover({ source: trigger });
  } catch {
    try {
      pop.showPopover();
    } catch {
      return;
    }
  }
  positionMenuFallback(trigger, pop);
  if (openViaKeyboard) {
    menuItems()[0]?.focus({ preventScroll: true });
  } else if (pointerInitiated) {
    trigger.focus({ preventScroll: true });
  }
  openViaKeyboard = false;
  pointerInitiated = false;
}

function onMenuToggle(e: Event) {
  const state = (e as ToggleEvent).newState;
  if (state === 'closed') {
    const trigger = activeTriggerEl;
    const wasPointer = closeActionWasPointer;
    closeActionWasPointer = false;
    menuEvent.value = null;
    menuTriggerId.value = null;
    activeTriggerEl = null;
    openViaKeyboard = false;
    pointerInitiated = false;
    if (wasPointer && trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
    }
  }
}

function onMenuKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeActionMenu(true);
    return;
  }
  if (e.key === 'Tab') {
    closeActionMenu(false);
    return;
  }
  if (supportsFocusGroup) {
    // Native focusgroup handles ArrowUp/ArrowDown; add Home/End
    if (e.key === 'Home' || e.key === 'End') {
      const items = menuItems();
      if (!items.length) return;
      e.preventDefault();
      (e.key === 'Home' ? items[0] : items[items.length - 1]).focus({ preventScroll: true });
    }
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const items = menuItems();
  if (!items.length) return;
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const next =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? items.length - 1
        : (current + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
  e.preventDefault();
  e.stopImmediatePropagation();
  items[next]?.focus({ preventScroll: true });
}

function onMenuItemPointerMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return;
  const btn = e.currentTarget as HTMLButtonElement;
  if (document.activeElement !== btn) {
    btn.focus({ preventScroll: true });
  }
}

function runMenuAction(
  e: MouseEvent,
  action: (ev: DoseEvent) => void
) {
  const ev = menuEvent.value;
  if (!ev) return;
  closeActionWasPointer = e.detail > 0;
  closeActionMenu(e.detail === 0);
  action(ev);
}

function onDocumentFocusIn(e: FocusEvent) {
  if (!isMenuOpen()) return;
  const target = e.target as Node | null;
  if (!target) return;
  if (actionMenuPopover.value?.contains(target) || activeTriggerEl?.contains(target)) return;
  closeActionMenu(false);
}

function onWindowResizeOrScroll() {
  if (isMenuOpen() && activeTriggerEl && actionMenuPopover.value && !supportsAnchorPosition) {
    positionMenuFallback(activeTriggerEl, actionMenuPopover.value);
  }
}

watch([currentPage, filterRoute, filterCompound, searchQuery, sortOrder], () => {
  closeActionMenu(false);
});

onMounted(() => {
  document.addEventListener('focusin', onDocumentFocusIn);
  window.addEventListener('resize', onWindowResizeOrScroll, { passive: true });
  window.addEventListener('scroll', onWindowResizeOrScroll, { passive: true });
});

onUnmounted(() => {
  document.removeEventListener('focusin', onDocumentFocusIn);
  window.removeEventListener('resize', onWindowResizeOrScroll);
  window.removeEventListener('scroll', onWindowResizeOrScroll);
});
</script>

<template>
  <section class="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 overflow-hidden">
    <!-- Compact header & toolbar -->
    <div class="px-4 sm:px-5 pt-4 pb-3 space-y-3 border-b border-slate-100 dark:border-slate-800">
      <div class="flex items-baseline justify-between gap-3">
        <div class="flex items-baseline gap-2.5 min-w-0">
          <h2 id="events-table-heading" class="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
            {{ t('events.history') }}
          </h2>
          <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {{ hasActiveFilters ? t('events.count', { n: filteredEvents.length, total: events.length }) : events.length }}
          </span>
        </div>

        <button
          v-if="hasActiveFilters"
          type="button"
          @click="resetFilters"
          class="text-xs font-medium text-pink-600 dark:text-pink-400 hover:underline whitespace-nowrap shrink-0 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          {{ t('events.resetFilters') }}
        </button>
      </div>

      <!-- Search & compact selects (replaces button wall) -->
      <div v-if="events.length > 0" class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div class="relative flex-1 min-w-0">
          <Search class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            ref="searchInput"
            v-model="searchQuery"
            type="search"
            :aria-label="t('events.search')"
            :placeholder="t('events.search')"
            class="w-full min-h-10 pl-9 pr-8 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-pink-500/70 focus:border-pink-400 transition-colors"
          />
          <button
            v-if="searchQuery"
            type="button"
            @click="searchQuery = ''"
            :aria-label="t('events.clearSearch')"
            class="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X class="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <div class="relative flex items-center flex-1 sm:flex-none">
            <SlidersHorizontal class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" aria-hidden="true" />
            <select
              v-model="filterRoute"
              :aria-label="t('events.route')"
              class="w-full sm:w-auto min-h-10 pl-8 pr-7 py-1.5 text-base sm:text-xs font-medium rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-500/70 transition-colors"
            >
              <option v-for="r in ROUTE_OPTIONS" :key="r" :value="r">
                {{ r === 'all' ? t('events.allRoutes') : (ROUTE_LABELS[r]?.label || r) }}
              </option>
            </select>
          </div>

          <select
            v-if="hasCpa"
            v-model="filterCompound"
            :aria-label="t('events.compound')"
            class="min-h-10 px-3 py-1.5 text-base sm:text-xs font-medium rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-500/70 transition-colors"
          >
            <option value="all">{{ t('events.allCompounds') }}</option>
            <option value="E2">E2</option>
            <option value="CPA">CPA</option>
          </select>

          <button
            type="button"
            @click="toggleSort"
            class="inline-flex items-center justify-center gap-1.5 min-h-10 px-3 text-xs font-medium rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
            :title="t('events.sort')"
            :aria-label="`${t('events.sort')} (${sortOrder === 'desc' ? t('events.descending') : t('events.ascending')})`"
          >
            <ArrowDownWideNarrow v-if="sortOrder === 'desc'" class="w-4 h-4" aria-hidden="true" />
            <ArrowUpNarrowWide v-else class="w-4 h-4" aria-hidden="true" />
            <span class="hidden sm:inline">{{ sortOrder === 'desc' ? t('events.descending') : t('events.ascending') }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Empty state -->
    <div v-if="events.length === 0" class="py-14 px-4 text-center space-y-3">
      <p class="text-sm font-medium text-slate-500 dark:text-slate-400">{{ t('chart.empty') }}</p>
      <button
        type="button"
        @click="emit('add')"
        class="inline-flex items-center gap-1.5 min-h-10 px-4 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
      >
        <Plus class="w-4 h-4" aria-hidden="true" /> {{ t('chart.firstDose') }}
      </button>
    </div>

    <!-- Filtered empty state -->
    <div v-else-if="filteredEvents.length === 0" class="py-12 px-4 text-center space-y-2.5">
      <p class="text-xs text-slate-500 dark:text-slate-400">{{ t('events.empty') }}</p>
      <button
        v-if="hasActiveFilters"
        type="button"
        @click="resetFilters"
        class="min-h-9 px-3 text-xs font-semibold text-pink-600 dark:text-pink-400 hover:underline rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
      >
        {{ t('events.resetFilters') }}
      </button>
    </div>

    <!-- Single semantic responsive table (adapts via @container query) -->
    <div
      v-else
      class="dose-table-region focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-pink-500"
      tabindex="0"
      role="region"
      aria-labelledby="events-table-heading"
    >
      <table class="dose-table text-left text-xs">
        <thead>
          <tr class="text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            <th scope="col" class="py-2.5 pl-5 pr-3 w-28">{{ t('events.time') }}</th>
            <th scope="col" class="py-2.5 px-3">{{ t('events.compound') }} / {{ t('events.route') }}</th>
            <th scope="col" class="py-2.5 px-3">{{ t('events.dose') }}</th>
            <th scope="col" class="py-2.5 px-3 w-24 text-right">{{ t('events.weightColumn') }}</th>
            <th scope="col" class="py-2.5 pl-2 pr-4 w-12 text-right">
              <span class="sr-only">{{ t('events.actions') }}</span>
            </th>
          </tr>
        </thead>

        <tbody v-for="group in groupedEvents" :key="group.dateKey">
          <tr class="dose-date-row">
            <td colspan="5" class="py-1.5 px-4 sm:px-5">
              <div class="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{{ group.label.main }}</span>
                <span
                  v-if="group.label.rel"
                  class="text-[10px] font-medium px-1.5 py-px rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                >{{ group.label.rel }}</span>
              </div>
            </td>
          </tr>

          <tr
            v-for="ev in group.items"
            :key="ev.id"
            class="dose-data-row group transition-colors"
            :class="ev.timeH > nowH
              ? 'bg-indigo-50/30 dark:bg-indigo-950/15 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/30'
              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'"
          >
            <!-- Time -->
            <td class="col-time py-3 pl-5 pr-3 whitespace-nowrap align-top">
              <div class="flex flex-col items-start gap-0.5">
                <span class="font-semibold text-slate-700 dark:text-slate-200 tabular-nums text-[13px] leading-snug">
                  {{ formatTimeH(ev.timeH, 'HH:mm') }}
                </span>
                <span
                  v-if="ev.timeH > nowH"
                  class="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 leading-none"
                >{{ t('entry.pending') }}</span>
                <span
                  v-else-if="isActivePatch(ev)"
                  class="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300 leading-none"
                >
                  <span class="w-1.5 h-1.5 rounded-full bg-cyan-500" aria-hidden="true"></span>
                  {{ t('entry.patchApply') }}
                </span>
              </div>
            </td>

            <!-- Route + Compound -->
            <td class="col-main py-3 px-3 align-top">
              <div class="flex items-center gap-2 flex-wrap leading-snug">
                <span
                  class="w-2 h-2 rounded-full shrink-0"
                  :style="{ backgroundColor: routeColor(ev.route) }"
                  aria-hidden="true"
                ></span>
                <span
                  class="font-bold text-[13px]"
                  :class="ev.ester === 'CPA' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-900 dark:text-slate-100'"
                >{{ ev.ester }}</span>
                <span class="text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums only-stacked">
                  {{ getPrimaryDoseText(ev) }}
                </span>
                <span class="only-table text-xs text-slate-500 dark:text-slate-400">
                  {{ ROUTE_LABELS[normalizeRoute(ev.route)]?.label || ev.route }}
                </span>
                <span
                  v-if="ESTER_LABELS[ev.ester]?.name && ESTER_LABELS[ev.ester]?.name !== ev.ester"
                  class="hidden lg:inline text-[11px] text-slate-400 dark:text-slate-500"
                >{{ ESTER_LABELS[ev.ester]?.name }}</span>
              </div>
            </td>

            <!-- Dose / details / note -->
            <td class="col-meta py-3 px-3 align-top text-slate-600 dark:text-slate-300">
              <div class="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 leading-snug">
                <span class="only-table font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {{ getPrimaryDoseText(ev) }}
                </span>
                <span class="only-stacked text-[11px] text-slate-500 dark:text-slate-400">
                  {{ ROUTE_LABELS[normalizeRoute(ev.route)]?.label || ev.route }}
                </span>
                <span
                  v-if="getSecondaryDetailText(ev)"
                  class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums"
                >{{ getSecondaryDetailText(ev) }}</span>
              </div>
              <p v-if="ev.extras?.note" class="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 break-words leading-snug">
                {{ ev.extras.note }}
              </p>
            </td>

            <!-- Weight (desktop) -->
            <td class="col-weight py-3 px-3 align-top text-right whitespace-nowrap text-slate-500 dark:text-slate-400 tabular-nums">
              {{ ev.weightKG || 60 }} kg
            </td>

            <!-- Single overflow trigger per row -->
            <td class="col-actions py-2 pl-2 pr-3 sm:pr-4 align-middle text-right">
              <button
                :id="`event-action-trigger-${ev.id}`"
                type="button"
                aria-haspopup="menu"
                :aria-expanded="menuEvent?.id === ev.id ? 'true' : 'false'"
                :aria-label="`${formatTimeH(ev.timeH, 'MM-dd HH:mm')} ${ev.ester} ${t('events.moreActions')}`"
                @pointerdown="onTriggerPointerDown"
                @keydown="onTriggerKeydown($event, ev)"
                @click="onTriggerClick($event, ev)"
                class="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/70 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
                :class="menuEvent?.id === ev.id ? 'bg-slate-200/70 dark:bg-slate-700/80 text-slate-800 dark:text-slate-100' : ''"
              >
                <MoreHorizontal class="w-4 h-4" aria-hidden="true" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Pagination footer -->
    <div
      v-if="totalPages > 1"
      class="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400"
    >
      <span class="tabular-nums">{{ pageRangeText }}</span>
      <div class="flex items-center gap-1">
        <button
          type="button"
          :disabled="currentPage <= 1"
          @click="currentPage--"
          :aria-label="t('events.previous')"
          class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          <ChevronLeft class="w-4 h-4" aria-hidden="true" />
        </button>
        <span class="px-2 tabular-nums font-medium text-slate-700 dark:text-slate-300">
          {{ currentPage }} / {{ totalPages }}
        </span>
        <button
          type="button"
          :disabled="currentPage >= totalPages"
          @click="currentPage++"
          :aria-label="t('events.next')"
          class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          <ChevronRight class="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!-- Shared row action popover menu -->
    <div
      ref="actionMenuPopover"
      popover="auto"
      class="action-menu-popover"
      @toggle="onMenuToggle"
      @keydown="onMenuKeydown"
    >
      <div
        ref="actionMenuGroup"
        focusgroup="menu nomemory"
        class="action-menu-surface"
        :role="supportsFocusGroup ? undefined : 'menu'"
        :aria-labelledby="menuTriggerId || undefined"
        :aria-label="menuTriggerId ? undefined : t('events.moreActions')"
      >
        <template v-if="menuEvent">
          <button
            v-if="isActivePatch(menuEvent)"
            type="button"
            data-tone="cyan"
            :role="supportsFocusGroup ? undefined : 'menuitem'"
            @pointermove="onMenuItemPointerMove"
            @click="runMenuAction($event, (ev) => emit('removePatch', ev))"
          >
            <Unplug class="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{{ t('events.removeThisPatch') }}</span>
          </button>
          <button
            v-else-if="menuEvent.timeH > nowH"
            type="button"
            data-tone="indigo"
            :role="supportsFocusGroup ? undefined : 'menuitem'"
            @pointermove="onMenuItemPointerMove"
            @click="runMenuAction($event, (ev) => emit('takeNow', ev))"
          >
            <CheckCircle2 class="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{{ t('events.takeNow') }}</span>
          </button>
          <button
            type="button"
            :role="supportsFocusGroup ? undefined : 'menuitem'"
            @pointermove="onMenuItemPointerMove"
            @click="runMenuAction($event, (ev) => emit('edit', ev))"
          >
            <Edit2 class="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span>{{ t('events.edit') }}</span>
          </button>
          <button
            type="button"
            :role="supportsFocusGroup ? undefined : 'menuitem'"
            @pointermove="onMenuItemPointerMove"
            @click="runMenuAction($event, (ev) => emit('copy', ev))"
          >
            <CopyPlus class="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span>{{ t('entry.copy') }}</span>
          </button>
          <hr aria-hidden="true" />
          <button
            type="button"
            data-tone="danger"
            :role="supportsFocusGroup ? undefined : 'menuitem'"
            @pointermove="onMenuItemPointerMove"
            @click="runMenuAction($event, (ev) => emit('delete', ev.id))"
          >
            <Trash2 class="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{{ t('events.delete') }}</span>
          </button>
        </template>
      </div>
    </div>
  </section>
</template>
