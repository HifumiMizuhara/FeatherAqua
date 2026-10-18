<script setup lang="ts">
import { ref, computed } from 'vue';
import { DoseEvent } from '../types';
import { formatTimeH, ROUTE_LABELS, ESTER_LABELS } from '../utils/formatters';
import {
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
  (e: 'edit', event: DoseEvent): void;
  (e: 'delete', id: string): void;
  (e: 'clear'): void;
  (e: 'loadExample'): void;
}>();

const filterRoute = ref<string>('all');
const searchQuery = ref<string>('');
const sortOrder = ref<'desc' | 'asc'>('desc');
const currentPage = ref<number>(1);
const pageSize = 15;

const filteredEvents = computed(() => {
  let list = [...props.events];

  if (filterRoute.value !== 'all') {
    list = list.filter(e => e.route === filterRoute.value);
  }

  if (searchQuery.value.trim()) {
    const q = searchQuery.value.toLowerCase();
    list = list.filter(e => 
      e.ester.toLowerCase().includes(q) ||
      e.route.toLowerCase().includes(q) ||
      e.id.toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => {
    return sortOrder.value === 'desc' ? b.timeH - a.timeH : a.timeH - b.timeH;
  });

  return list;
});

const totalPages = computed(() => {
  return Math.max(1, Math.ceil(filteredEvents.value.length / pageSize));
});

const paginatedEvents = computed(() => {
  const start = (currentPage.value - 1) * pageSize;
  return filteredEvents.value.slice(start, start + pageSize);
});

function toggleSort() {
  sortOrder.value = sortOrder.value === 'desc' ? 'asc' : 'desc';
}

function getDetailsText(ev: DoseEvent): string {
  if (ev.route === 'patchApply') {
    const rate = ev.extras?.releaseRateUGPerDay || 50;
    return `释放率: ${rate} µg/d (佩戴中)`;
  }
  if (ev.route === 'patchRemove') {
    return ev.extras?.patchRemovalFor ? `撕除贴片 (${ev.extras.patchRemovalFor.slice(0, 8)}...)` : '撕除贴片';
  }
  if (ev.route === 'sublingual') {
    const tierNames = ['快速含服 (~2m)', '随性含服 (~5m)', '标准含服 (~10m)', '严格含服 (~15m)'];
    const tier = ev.extras?.sublingualTier ?? 2;
    return `${ev.doseMG} mg (${tierNames[tier] || '标准'})`;
  }
  if (ev.route === 'gel') {
    return `${ev.doseMG} mg (${ev.extras?.areaCm2 || 750} cm²)`;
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
          <h3 class="text-sm font-bold text-slate-800 dark:text-slate-100">用药历史明细</h3>
          <p class="text-xs text-slate-400">共 {{ filteredEvents.length }} 条记录 (总计 {{ events.length }} 条)</p>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="flex items-center gap-2">
        <button
          v-if="events.length === 0"
          @click="emit('loadExample')"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 transition-all"
        >
          载入示例演示
        </button>
        <button
          v-if="events.length > 0"
          @click="emit('clear')"
          class="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
          title="清空当前所有用药记录"
        >
          <Trash2 class="w-3.5 h-3.5" /> <span class="hidden sm:inline">清空记录</span>
        </button>
        <button
          @click="emit('add')"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
        >
          <Plus class="w-3.5 h-3.5" /> 新增用药
        </button>
      </div>
    </div>

    <!-- Filter & Search Bar (Mobile horizontal scroll for routes) -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
      <div class="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
        <button
          v-for="r in ['all', 'sublingual', 'oral', 'patchApply', 'patchRemove', 'gel', 'injection']"
          :key="r"
          @click="filterRoute = r; currentPage = 1"
          class="px-2.5 py-1 text-xs rounded-lg transition-colors font-medium whitespace-nowrap shrink-0"
          :class="filterRoute === r
            ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'"
        >
          {{ r === 'all' ? '全部途径' : (ROUTE_LABELS[r]?.label || r) }}
        </button>
      </div>

      <div class="flex items-center gap-2 justify-between sm:justify-end">
        <div class="relative flex-1 sm:flex-none">
          <Search class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            v-model="searchQuery"
            placeholder="搜索药物或ID..."
            class="w-full sm:w-44 pl-8 pr-3 py-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500"
          />
        </div>
        <button
          @click="toggleSort"
          class="flex items-center gap-1 px-2.5 py-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          title="切换时间排序"
        >
          <ArrowUpDown class="w-3 h-3" />
          <span>{{ sortOrder === 'desc' ? '降序' : '升序' }}</span>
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
          </span>
          <div class="flex items-center gap-1">
            <button
              @click="emit('edit', ev)"
              class="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-700 transition-colors"
              title="编辑"
            >
              <Edit2 class="w-3.5 h-3.5" />
            </button>
            <button
              @click="emit('delete', ev.id)"
              class="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
              title="删除"
            >
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60">
          <div class="flex items-center gap-1.5">
            <span
              class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border"
              :class="ROUTE_LABELS[ev.route]?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200'"
            >
              {{ ROUTE_LABELS[ev.route]?.label || ev.route }}
            </span>
            <span class="font-bold" :class="ev.ester === 'CPA' ? 'text-indigo-600 dark:text-indigo-400' : 'text-pink-600 dark:text-pink-400'">
              {{ ev.ester }}
            </span>
          </div>
          <span class="font-semibold text-slate-800 dark:text-slate-200">
            {{ getDetailsText(ev) }}
          </span>
        </div>

        <div class="flex items-center justify-between text-[11px] text-slate-400">
          <span>{{ ESTER_LABELS[ev.ester]?.name || ev.ester }}</span>
          <span>体重: {{ ev.weightKG || 60 }} kg</span>
        </div>
      </div>

      <div v-if="paginatedEvents.length === 0" class="py-8 text-center text-slate-400 text-xs">
        没有找到匹配的用药记录
      </div>
    </div>

    <!-- Desktop Table View (>= sm) -->
    <div class="hidden sm:block overflow-x-auto">
      <table class="w-full text-left text-xs border-collapse">
        <thead>
          <tr class="border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold">
            <th class="py-2.5 px-3">用药时间</th>
            <th class="py-2.5 px-3">给药途径</th>
            <th class="py-2.5 px-3">化合物 / 药物</th>
            <th class="py-2.5 px-3">剂量 / 详细参数</th>
            <th class="py-2.5 px-3">记录体重</th>
            <th class="py-2.5 px-3 text-right">操作</th>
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
            </td>

            <!-- Route Badge -->
            <td class="py-2.5 px-3 whitespace-nowrap">
              <span
                class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border"
                :class="ROUTE_LABELS[ev.route]?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200'"
              >
                {{ ROUTE_LABELS[ev.route]?.label || ev.route }}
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
                <button
                  @click="emit('edit', ev)"
                  class="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                  title="编辑"
                >
                  <Edit2 class="w-3.5 h-3.5" />
                </button>
                <button
                  @click="emit('delete', ev.id)"
                  class="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                  title="删除"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </td>
          </tr>

          <tr v-if="paginatedEvents.length === 0">
            <td colspan="6" class="py-8 text-center text-slate-400">
              没有找到匹配的用药记录
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Pagination -->
    <div v-if="totalPages > 1" class="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-500">
      <div>第 {{ currentPage }} / {{ totalPages }} 页</div>
      <div class="flex items-center gap-1">
        <button
          :disabled="currentPage <= 1"
          @click="currentPage--"
          class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          上一页
        </button>
        <button
          :disabled="currentPage >= totalPages"
          @click="currentPage++"
          class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          下一页
        </button>
      </div>
    </div>
  </div>
</template>
