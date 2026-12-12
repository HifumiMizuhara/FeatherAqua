<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue';
import { DoseEvent } from '../types';
import { normalizeRoute, getPatchInstanceId, findPatchRemoval, isScrotalEvent } from '../pk/pk_model';
import { formatTimeH, ROUTE_LABELS, ESTER_LABELS } from '../utils/formatters';
import { t } from '../i18n';
import {
  CopyPlus,
  ListFilter,
  Trash2,
  Edit2,
  Plus,
  Pill,
  Search,
  ArrowUpDown
} from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
}>();

const emit = defineEmits<{
  (e: 'add'): void;
  (e: 'copy', event: DoseEvent): void;
  (e: 'edit', event: DoseEvent): void;
  (e: 'delete', id: string): void;
  (e: 'loadExample'): void;
}>();

const nowH = ref(Date.now() / 3600000);
const timer = window.setInterval(() => nowH.value = Date.now() / 3600000, 15000);
onUnmounted(() => clearInterval(timer));
const filterRoute = ref<string>('all');
const searchQuery = ref<string>('');
const sortOrder = ref<'desc' | 'asc'>('desc');
const currentPage = ref<number>(1);
const pageSize = 15;

const filteredEvents = computed(() => {
  let list = [...props.events];

  if (filterRoute.value !== 'all') {
    list = list.filter(e => normalizeRoute(e.route) === filterRoute.value);
  }

  if (searchQuery.value.trim()) {
    const q = searchQuery.value.trim().toLowerCase();
    list = list.filter((e) => {
      const normR = normalizeRoute(e.route);
      const routeLabel = ROUTE_LABELS[normR]?.label?.toLowerCase() || '';
      const esterInfo = ESTER_LABELS[e.ester];
      const esterName = esterInfo?.name?.toLowerCase() || '';
      const esterFull = esterInfo?.full?.toLowerCase() || '';
      return (
        e.ester.toLowerCase().includes(q) ||
        e.route.toLowerCase().includes(q) ||
        normR.toLowerCase().includes(q) ||
        routeLabel.includes(q) ||
        esterName.includes(q) ||
        esterFull.includes(q) ||
        e.id.toLowerCase().includes(q)
      );
    });
  }

  list.sort((a, b) => {
    return sortOrder.value === 'desc' ? b.timeH - a.timeH : a.timeH - b.timeH;
  });

  return list;
});

const totalPages = computed(() => {
  return Math.max(1, Math.ceil(filteredEvents.value.length / pageSize));
});

watch(searchQuery, () => {
  currentPage.value = 1;
});

watch(totalPages, (tp) => {
  if (currentPage.value > tp) {
    currentPage.value = tp;
  }
});

const paginatedEvents = computed(() => {
  const start = (currentPage.value - 1) * pageSize;
  return filteredEvents.value.slice(start, start + pageSize);
});

function toggleSort() {
  sortOrder.value = sortOrder.value === 'desc' ? 'asc' : 'desc';
}

function getDetailsText(ev: DoseEvent): string {
  const normR = normalizeRoute(ev.route);
  if (normR === 'patchApply') {
    const rate = ev.extras?.releaseRateUGPerDay;
    if (!rate) return ev.doseMG + ' mg';
    const removal = findPatchRemoval(ev, props.events);
    if (removal && removal.timeH > nowH.value) {
      return rate + ' µg/d · ' + t('entry.patchRemove') + ' (' + t('entry.pending') + ') ' + formatTimeH(removal.timeH, 'MM-dd HH:mm');
    }
    if (removal) {
      return t('events.removedRate', { rate, time: formatTimeH(removal.timeH, 'MM-dd HH:mm') });
    }
    return ev.timeH > nowH.value ? rate + ' µg/d' : t('events.activeRate', { rate });
  }
  if (normR === 'patchRemove') {
    const patch = props.events.find(e => normalizeRoute(e.route) === 'patchApply' && getPatchInstanceId(e) === ev.extras?.patchRemovalFor);
    if (!patch) return t('events.removed');
    const minutes = Math.floor((ev.timeH - patch.timeH) * 60 + 1e-6);
    return t('entry.patchApply') + ' ' + formatTimeH(patch.timeH, 'MM-dd HH:mm') + ' · ' +
      t('entry.elapsed', { h: Math.floor(minutes / 60), m: minutes % 60 });
  }
  if (normR === 'sublingual') {
    const tierNames = [t('events.quickShort'), t('events.casualShort'), t('events.normalShort'), t('events.strictShort')];
    const tier = ev.extras?.sublingualTier ?? 2;
    return `${ev.doseMG} mg (${tierNames[tier] || t('events.standard')})`;
  }
  if (normR === 'gel') {
    const site = ev.extras?.gelSite ?? ev.extras?.site;
    const isScrotal = isScrotalEvent(ev);
    const siteLabel = isScrotal ? t('events.scrotum') : (site === 1 ? t('events.thigh') : t('events.armTorso'));
    const area = ev.extras?.areaCm2 ?? ev.extras?.areaCM2 ?? (isScrotal ? 50 : 750);
    return `${ev.doseMG} mg (${siteLabel}, ${area} cm²)`;
  }
  return `${ev.doseMG} mg`;
}
</script>

<template>
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-5 flex flex-col gap-3.5 sm:gap-4">
    <!-- Table Header & Controls -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2">
        <div class="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300 shrink-0">
          <Pill class="w-4 h-4" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-slate-800 dark:text-slate-100">{{ t('events.history') }}</h3>
          <p class="text-xs text-slate-400">{{ t('events.count', { n: filteredEvents.length, total: events.length }) }}</p>
        </div>
      </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <button
            v-if="events.length === 0"
            @click="emit('loadExample')"
            class="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 transition-all shrink-0"
          >
            {{ t('events.demo') }}
          </button>
          <button
            @click="emit('add')"
            class="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all shrink-0"
          >
            <Plus class="w-3.5 h-3.5" /> {{ t('events.add') }}
          </button>
        </div>
    </div>

    <!-- Filter & Search Bar (Mobile horizontal scroll for routes) -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
      <div class="relative min-w-0">
        <div class="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 pr-6">
          <button
            v-for="r in ['all', 'sublingual', 'oral', 'patchApply', 'patchRemove', 'gel', 'injection']"
            :key="r"
            @click="filterRoute = r; currentPage = 1"
            class="px-2.5 py-1 text-xs rounded-lg transition-colors font-medium whitespace-nowrap shrink-0"
            :class="filterRoute === r
              ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white font-semibold'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'"
          >
            {{ r === 'all' ? t('events.allRoutes') : (ROUTE_LABELS[r]?.label || r) }}
          </button>
        </div>
        <div class="pointer-events-none absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-white dark:from-slate-900 to-transparent sm:hidden"></div>
      </div>

      <div class="flex items-center gap-2 justify-between sm:justify-end">
        <div class="relative flex-1 sm:flex-none">
          <Search class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            v-model="searchQuery"
            :placeholder="t('events.search')"
            class="w-full sm:w-44 pl-8 pr-3 py-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500"
          />
        </div>
        <button
          @click="toggleSort"
          class="flex items-center gap-1 px-2.5 py-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          :title="t('events.sort')"
        >
          <ArrowUpDown class="w-3 h-3" />
          <span>{{ sortOrder === 'desc' ? t('events.descending') : t('events.ascending') }}</span>
        </button>
      </div>
    </div>

    <!-- Mobile Card Stream View (< sm) -->
    <div class="sm:hidden space-y-2.5">
      <div
        v-for="ev in paginatedEvents"
        :key="ev.id"
        class="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col gap-2"
      >
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {{ formatTimeH(ev.timeH, 'yyyy-MM-dd HH:mm') }}
            <span v-if="ev.timeH > nowH" class="inline-block text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 rounded px-1">{{ t('entry.pending') }}</span>
          </span>
          <div class="flex items-center gap-1.5">
            <button @click="emit('copy', ev)" :title="t('entry.copy')" :aria-label="t('entry.copy')"
              class="grid place-items-center w-10 h-10 rounded-lg text-pink-600 dark:text-pink-400 hover:bg-pink-100 dark:hover:bg-pink-950">
              <CopyPlus class="w-4 h-4" />
            </button>
            <button
              @click="emit('edit', ev)"
              class="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-700 active:scale-95 transition-all"
              :title="t('events.edit')"
            >
              <Edit2 class="w-4 h-4" />
            </button>
            <button
              @click="emit('delete', ev.id)"
              class="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 active:scale-95 transition-all"
              :title="t('events.delete')"
            >
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span
              class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0"
              :class="ROUTE_LABELS[normalizeRoute(ev.route)]?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200'"
            >
              {{ ROUTE_LABELS[normalizeRoute(ev.route)]?.label || ev.route }}
            </span>
            <span class="font-bold truncate" :class="ev.ester === 'CPA' ? 'text-indigo-600 dark:text-indigo-400' : 'text-pink-600 dark:text-pink-400'">
              {{ ev.ester }}
            </span>
          </div>
          <span class="font-semibold text-slate-800 dark:text-slate-200 truncate text-right">
            {{ getDetailsText(ev) }}
          </span>
        </div>

        <div class="flex items-center justify-between text-[11px] text-slate-400">
          <span class="truncate pr-2">{{ ESTER_LABELS[ev.ester]?.name || ev.ester }}</span>
          <span class="shrink-0">{{ t('events.weight', { w: ev.weightKG || 60 }) }}</span>
        </div>
      </div>

      <div v-if="paginatedEvents.length === 0" class="py-8 text-center text-slate-400 text-xs">
        {{ t('events.empty') }}
      </div>
    </div>

    <!-- Desktop Table View (>= sm) -->
    <div class="hidden sm:block overflow-x-auto">
      <table class="w-full text-left text-xs border-collapse">
        <thead>
          <tr class="border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold">
            <th class="py-2.5 px-3">{{ t('events.time') }}</th>
            <th class="py-2.5 px-3">{{ t('events.route') }}</th>
            <th class="py-2.5 px-3">{{ t('events.compound') }}</th>
            <th class="py-2.5 px-3">{{ t('events.dose') }}</th>
            <th class="py-2.5 px-3">{{ t('events.weightColumn') }}</th>
            <th class="py-2.5 px-3 text-right">{{ t('events.actions') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 dark:divide-slate-800/60">
          <tr
            v-for="ev in paginatedEvents"
            :key="ev.id"
            class="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors group"
          >
            <!-- Time -->
            <td class="py-2.5 px-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
              {{ formatTimeH(ev.timeH, 'yyyy-MM-dd HH:mm') }}
            <span v-if="ev.timeH > nowH" class="inline-block text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 rounded px-1">{{ t('entry.pending') }}</span>
            </td>

            <!-- Route Badge -->
            <td class="py-2.5 px-3 whitespace-nowrap">
              <span
                class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border"
                :class="ROUTE_LABELS[normalizeRoute(ev.route)]?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200'"
              >
                {{ ROUTE_LABELS[normalizeRoute(ev.route)]?.label || ev.route }}
              </span>
            </td>

            <!-- Ester -->
            <td class="py-2.5 px-3 whitespace-nowrap font-semibold" :class="ev.ester === 'CPA' ? 'text-indigo-600 dark:text-indigo-400' : 'text-pink-600 dark:text-pink-400'">
              {{ ev.ester }}
              <span class="text-[11px] text-slate-400 font-normal">({{ ESTER_LABELS[ev.ester]?.name || ev.ester }})</span>
            </td>

            <!-- Dose & Details -->
            <td class="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
              {{ getDetailsText(ev) }}
            </td>

            <!-- Weight -->
            <td class="py-2.5 px-3 whitespace-nowrap text-slate-500">
              {{ ev.weightKG || 60 }} kg
            </td>

            <!-- Actions -->
            <td class="py-2.5 px-3 text-right whitespace-nowrap">
              <div class="flex items-center justify-end gap-1">
                <button @click="emit('copy', ev)" :title="t('entry.copy')" :aria-label="t('entry.copy')"
                  class="grid place-items-center w-10 h-10 rounded-lg text-pink-600 dark:text-pink-400 hover:bg-pink-100 dark:hover:bg-pink-950">
                  <CopyPlus class="w-4 h-4" />
                </button>
                <button
                  @click="emit('edit', ev)"
                  class="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                  :title="t('events.edit')"
                >
                  <Edit2 class="w-3.5 h-3.5" />
                </button>
                <button
                  @click="emit('delete', ev.id)"
                  class="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                  :title="t('events.delete')"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </td>
          </tr>

          <tr v-if="paginatedEvents.length === 0">
            <td colspan="6" class="py-8 text-center text-slate-400">
              {{ t('events.empty') }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Pagination -->
    <div v-if="totalPages > 1" class="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-500">
      <div>{{ t('events.page', { cur: currentPage, total: totalPages }) }}</div>
      <div class="flex items-center gap-1">
        <button
          :disabled="currentPage <= 1"
          @click="currentPage--"
          class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {{ t('events.previous') }}
        </button>
        <button
          :disabled="currentPage >= totalPages"
          @click="currentPage++"
          class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {{ t('events.next') }}
        </button>
      </div>
    </div>
  </div>
</template>
