<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import * as echarts from 'echarts';
import { PkSimulator } from '../pk/pk_model';
import { DoseEvent, SimPoint, TimeWindowOption } from '../types';
import { formatTimeH, timeHToDate, ROUTE_LABELS } from '../utils/formatters';
import {
  Calendar,
  Layers,
  Sparkles,
  Download,
  Crosshair,
  SlidersHorizontal,
  ChevronDown,
  Clock,
  Plus,
  Upload,
  Pill
} from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
  darkMode?: boolean;
}>();

const emit = defineEmits<{
  (e: 'openAdd'): void;
  (e: 'openImport'): void;
  (e: 'loadExample'): void;
}>();

const chartContainer = ref<HTMLDivElement | null>(null);
let chartInstance: echarts.ECharts | null = null;

// Controls
const timeWindow = ref<TimeWindowOption>('7d');
const showBreakdown = ref<boolean>(false);
const showCpa = ref<boolean>(true);
const showNowLine = ref<boolean>(true);
const showEventMarkers = ref<boolean>(true);

// Target Range Customization
const showTargetRange = ref<boolean>(true);
const targetRangeMode = ref<'100-200' | '50-150' | 'custom'>('100-200');
const customMin = ref<number>(80);
const customMax = ref<number>(220);
const isTargetMenuOpen = ref<boolean>(false);

const activeTargetRange = computed(() => {
  if (targetRangeMode.value === '100-200') {
    return { min: 100, max: 200, label: '100 ~ 200 pg/mL (WPATH推荐)' };
  } else if (targetRangeMode.value === '50-150') {
    return { min: 50, max: 150, label: '50 ~ 150 pg/mL (保守/维持)' };
  } else {
    const min = Number(customMin.value) || 0;
    const max = Number(customMax.value) || 300;
    return { min, max, label: `${min} ~ ${max} pg/mL (自定义)` };
  }
});

// Simulator instance
const simulator = computed(() => {
  return new PkSimulator(props.events);
});

// Current Reference Time (Now)
const nowTimestamp = ref<number>(Date.now());
// Update now periodically (every 1 min)
let timer: any = null;

// Time range calculation
const timeRangeBounds = computed(() => {
  const evs = props.events;
  const nowH = nowTimestamp.value / (3600 * 1000);

  if (!evs || evs.length === 0) {
    return { startH: nowH - 168, endH: nowH + 24, stepH: 15 / 60 };
  }

  const times = evs.map(e => e.timeH);
  const minEventH = Math.min(...times);
  const maxEventH = Math.max(...times);

  // If now is reasonably close to events (within 120 days), center/anchor around now
  const isNowRelevant = Math.abs(nowH - maxEventH) < 24 * 120;
  const anchorH = isNowRelevant ? nowH : maxEventH;

  if (timeWindow.value === '1d') {
    // 24 hours back, 6 hours forward to see next trend
    return {
      startH: anchorH - 24,
      endH: anchorH + 6,
      stepH: 5 / 60, // 5 min step
    };
  } else if (timeWindow.value === '7d') {
    return {
      startH: anchorH - 7 * 24,
      endH: anchorH + 12,
      stepH: 15 / 60, // 15 min step
    };
  } else if (timeWindow.value === '15d') {
    return {
      startH: anchorH - 15 * 24,
      endH: anchorH + 24,
      stepH: 30 / 60, // 30 min step
    };
  } else if (timeWindow.value === '30d') {
    return {
      startH: anchorH - 30 * 24,
      endH: anchorH + 24,
      stepH: 1.0, // 1 hour step
    };
  } else {
    // All
    const startH = Math.min(minEventH - 6, anchorH - 24);
    const endH = Math.max(maxEventH + 24, anchorH + 24);
    const spanH = endH - startH;
    const stepH = spanH > 24 * 90 ? 2.0 : spanH > 24 * 30 ? 1.0 : 0.25;
    return { startH, endH, stepH };
  }
});

// Grid simulation data
const simulationPoints = computed<SimPoint[]>(() => {
  const { startH, endH, stepH } = timeRangeBounds.value;
  return simulator.value.simulateGrid(startH, endH, stepH);
});

// Current concentrations at "Now"
const currentNowConcentration = computed(() => {
  const nowH = nowTimestamp.value / (3600 * 1000);
  return {
    e2: simulator.value.concentrationAt(nowH),
    cpa: simulator.value.cpaConcentrationAt(nowH),
    timeStr: formatTimeH(nowH, 'yyyy-MM-dd HH:mm:ss'),
  };
});

// Summary Stats for active window
const windowStats = computed(() => {
  const pts = simulationPoints.value;
  if (pts.length === 0) return { e2Avg: 0, e2Max: 0, e2Min: 0, cpaAvg: 0, cpaMax: 0, cpaMin: 0 };
  
  let sumE2 = 0;
  let maxE2 = 0;
  let minE2 = Infinity;
  let sumCpa = 0;
  let maxCpa = 0;
  let minCpa = Infinity;

  for (const p of pts) {
    sumE2 += p.e2Total;
    if (p.e2Total > maxE2) maxE2 = p.e2Total;
    if (p.e2Total < minE2) minE2 = p.e2Total;

    sumCpa += p.cpa;
    if (p.cpa > maxCpa) maxCpa = p.cpa;
    if (p.cpa < minCpa) minCpa = p.cpa;
  }

  return {
    e2Avg: sumE2 / pts.length,
    e2Max: maxE2,
    e2Min: minE2 === Infinity ? 0 : minE2,
    cpaAvg: sumCpa / pts.length,
    cpaMax: maxCpa,
    cpaMin: minCpa === Infinity ? 0 : minCpa,
  };
});

function initChart() {
  if (!chartContainer.value) return;
  if (chartInstance) {
    chartInstance.dispose();
  }
  chartInstance = echarts.init(chartContainer.value);
  updateChartOptions();
}

function updateChartOptions() {
  if (!chartInstance) return;

  const isDark = props.darkMode;
  const pts = simulationPoints.value;
  const { startH, endH } = timeRangeBounds.value;
  const nowMs = nowTimestamp.value;

  const e2Data = pts.map(p => [p.timestampMs, Math.round(p.e2Total * 10) / 10]);
  const cpaData = pts.map(p => [p.timestampMs, Math.round(p.cpa * 10) / 10]);

  const slData = pts.map(p => [p.timestampMs, Math.round(p.e2Sublingual * 10) / 10]);
  const oralData = pts.map(p => [p.timestampMs, Math.round(p.e2Oral * 10) / 10]);
  const patchData = pts.map(p => [p.timestampMs, Math.round(p.e2Patch * 10) / 10]);
  const gelData = pts.map(p => [p.timestampMs, Math.round(p.e2Gel * 10) / 10]);
  const injData = pts.map(p => [p.timestampMs, Math.round(p.e2Injection * 10) / 10]);

  // Mark points for events in this window
  const eventMarkPoints: any[] = [];
  if (showEventMarkers.value) {
    for (const ev of props.events) {
      if (ev.timeH >= startH && ev.timeH <= endH) {
        const ms = Math.round(ev.timeH * 3600 * 1000);
        const routeInfo = ROUTE_LABELS[ev.route] || { label: ev.route, color: '#ec4899' };
        const labelText = ev.route === 'patchApply'
          ? `贴片 ${ev.extras?.releaseRateUGPerDay || 50}µg`
          : ev.route === 'patchRemove'
          ? `撕贴片`
          : `${ev.ester} ${ev.doseMG}mg`;

        eventMarkPoints.push({
          coord: [ms, simulator.value.concentrationAt(ev.timeH)],
          value: labelText,
          itemStyle: {
            color: routeInfo.color,
          },
        });
      }
    }
  }

  // MarkLines: Target range lines + "Now" vertical line
  const markLineData: any[] = [];

  // 1. "Now" vertical line
  if (showNowLine.value) {
    markLineData.push({
      name: '现在',
      xAxis: nowMs,
      lineStyle: {
        color: '#f43f5e', // rose-500
        width: 2,
        type: 'dashed',
      },
      label: {
        formatter: '📍 现在',
        position: 'insideEndTop',
        color: '#f43f5e',
        fontWeight: 'bold',
        fontSize: 12,
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.92)',
        padding: [3, 8],
        borderRadius: 6,
        borderWidth: 1,
        borderColor: 'rgba(244, 63, 94, 0.4)',
      },
    });
  }

  // 2. Target Range horizontal lines
  if (showTargetRange.value) {
    const { min, max } = activeTargetRange.value;
    markLineData.push(
      {
        name: `目标下限 (${min} pg/mL)`,
        yAxis: min,
        lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
        label: {
          position: 'insideEndTop',
          formatter: `目标下限: ${min} pg/mL`,
          color: '#10b981',
          fontSize: 11,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
          padding: [2, 6],
          borderRadius: 4,
        },
      },
      {
        name: `目标上限 (${max} pg/mL)`,
        yAxis: max,
        lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
        label: {
          position: 'insideEndTop',
          formatter: `目标上限: ${max} pg/mL`,
          color: '#10b981',
          fontSize: 11,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
          padding: [2, 6],
          borderRadius: 4,
        },
      }
    );
  }

  // MarkArea: Target range shaded band
  const markAreaData = showTargetRange.value
    ? [
        [
          {
            name: '目标血药浓度区间',
            yAxis: activeTargetRange.value.min,
            itemStyle: {
              color: isDark ? 'rgba(16, 185, 129, 0.09)' : 'rgba(16, 185, 129, 0.08)',
            },
          },
          {
            yAxis: activeTargetRange.value.max,
          },
        ],
      ]
    : [];

  const series: any[] = [];

  // Main E2 curve
  series.push({
    name: '雌二醇 E2 总浓度',
    type: 'line',
    yAxisIndex: 0,
    data: e2Data,
    smooth: true,
    showSymbol: false,
    lineStyle: {
      width: 2.5,
      color: '#ec4899', // Pink
    },
    itemStyle: {
      color: '#ec4899',
    },
    areaStyle: {
      color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: 'rgba(236, 72, 153, 0.28)' },
        { offset: 1, color: 'rgba(236, 72, 153, 0.01)' },
      ]),
    },
    markPoint: {
      symbol: 'pin',
      symbolSize: 32,
      data: eventMarkPoints,
      label: {
        fontSize: 10,
        color: '#fff',
        formatter: (params: any) => params.value,
      },
    },
    markLine: markLineData.length > 0 ? {
      silent: true,
      symbol: ['none', 'none'],
      data: markLineData,
    } : undefined,
    markArea: markAreaData.length > 0 ? {
      silent: true,
      data: markAreaData,
    } : undefined,
  });

  // Breakdown routes (optional)
  if (showBreakdown.value) {
    series.push(
      {
        name: '舌下含服 (Sublingual)',
        type: 'line',
        yAxisIndex: 0,
        data: slData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#db2777' },
      },
      {
        name: '口服吞服 (Oral)',
        type: 'line',
        yAxisIndex: 0,
        data: oralData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#f59e0b' },
      },
      {
        name: '透皮贴剂 (Patch)',
        type: 'line',
        yAxisIndex: 0,
        data: patchData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#06b6d4' },
      },
      {
        name: '经皮凝胶 (Gel)',
        type: 'line',
        yAxisIndex: 0,
        data: gelData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#10b981' },
      },
      {
        name: '注射 (Injection)',
        type: 'line',
        yAxisIndex: 0,
        data: injData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#8b5cf6' },
      }
    );
  }

  // CPA curve (secondary y-axis)
  if (showCpa.value) {
    series.push({
      name: '醋酸环丙孕酮 CPA',
      type: 'line',
      yAxisIndex: 1,
      data: cpaData,
      smooth: true,
      showSymbol: false,
      lineStyle: {
        width: 2.2,
        color: '#6366f1', // Indigo
      },
      itemStyle: {
        color: '#6366f1',
      },
      areaStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: 'rgba(99, 102, 241, 0.18)' },
          { offset: 1, color: 'rgba(99, 102, 241, 0.0)' },
        ]),
      },
    });
  }

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  const option: echarts.EChartsOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      confine: true, // Prevent tooltip overflow on mobile screens
      axisPointer: {
        type: 'cross',
        crossStyle: { color: isDark ? '#64748b' : '#94a3b8' },
      },
      backgroundColor: isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
      borderColor: isDark ? '#334155' : '#e2e8f0',
      borderWidth: 1,
      textStyle: { color: isDark ? '#f1f5f9' : '#0f172a', fontSize: isMobile ? 11 : 12 },
      formatter: (params: any) => {
        if (!Array.isArray(params) || params.length === 0) return '';
        const timestamp = params[0].value[0];
        const dateStr = formatTimeH(timestamp / (3600 * 1000), 'yyyy-MM-dd HH:mm');
        const isNearNow = Math.abs(timestamp - nowMs) < 6 * 60 * 1000;

        let html = `
          <div class="flex items-center justify-between gap-3 text-xs mb-1">
            <span class="font-medium text-slate-500">${dateStr}</span>
            ${isNearNow ? '<span class="px-1.5 py-0.2 bg-rose-500 text-white rounded text-[10px] font-bold">现在</span>' : ''}
          </div>
        `;
        for (const item of params) {
          const val = item.value[1];
          const unit = item.seriesName.includes('CPA') ? 'ng/mL' : 'pg/mL';
          html += `
            <div class="flex items-center justify-between gap-4 text-xs py-0.5">
              <span class="flex items-center gap-1.5">
                <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};"></span>
                <span>${item.seriesName}</span>
              </span>
              <span class="font-bold">${val} ${unit}</span>
            </div>
          `;
        }
        return html;
      },
    },
    legend: {
      top: 0,
      right: isMobile ? 4 : 16,
      textStyle: {
        color: isDark ? '#cbd5e1' : '#475569',
        fontSize: isMobile ? 10 : 12,
      },
      icon: 'roundRect',
    },
    grid: {
      left: isMobile ? 38 : '4%',
      right: isMobile ? (showCpa.value ? 38 : 12) : '4%',
      top: isMobile ? 36 : 48,
      bottom: isMobile ? 42 : 60,
      containLabel: true,
    },
    xAxis: {
      type: 'time',
      boundaryGap: ['0%', '0%'],
      axisLine: { lineStyle: { color: isDark ? '#334155' : '#cbd5e1' } },
      axisLabel: {
        color: isDark ? '#94a3b8' : '#64748b',
        fontSize: isMobile ? 10 : 11,
        formatter: (val: number) => {
          const d = new Date(val);
          const hh = d.getHours().toString().padStart(2, '0');
          const mm = d.getMinutes().toString().padStart(2, '0');
          const m = (d.getMonth() + 1).toString().padStart(2, '0');
          const day = d.getDate().toString().padStart(2, '0');
          return timeWindow.value === '1d' ? `${hh}:${mm}` : `${m}-${day}\n${hh}:${mm}`;
        },
      },
      splitLine: {
        show: true,
        lineStyle: {
          color: isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.8)',
          type: 'dashed',
        },
      },
    },
    yAxis: [
      {
        type: 'value',
        name: isMobile ? 'E2 (pg/mL)' : '雌二醇 E2 (pg/mL)',
        nameTextStyle: {
          color: '#ec4899',
          padding: isMobile ? [0, 0, 0, 0] : [0, 0, 0, 10],
          fontSize: isMobile ? 10 : 12,
          fontWeight: 'bold',
        },
        position: 'left',
        axisLine: { show: true, lineStyle: { color: '#ec4899' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 10 : 11 },
        splitLine: {
          show: true,
          lineStyle: {
            color: isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.8)',
          },
        },
      },
      {
        type: 'value',
        name: isMobile ? 'CPA (ng/mL)' : '抗雄 CPA (ng/mL)',
        nameTextStyle: {
          color: '#6366f1',
          padding: isMobile ? [0, 0, 0, 0] : [0, 10, 0, 0],
          fontSize: isMobile ? 10 : 12,
          fontWeight: 'bold',
        },
        position: 'right',
        show: showCpa.value,
        axisLine: { show: true, lineStyle: { color: '#6366f1' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 10 : 11 },
        splitLine: { show: false },
      },
    ],
    dataZoom: [
      {
        type: 'slider',
        show: true,
        bottom: isMobile ? 2 : 8,
        height: isMobile ? 14 : 20,
        borderColor: 'transparent',
        backgroundColor: isDark ? '#1e293b' : '#f1f5f9',
        fillerColor: isDark ? 'rgba(236, 72, 153, 0.25)' : 'rgba(236, 72, 153, 0.2)',
        handleStyle: { color: '#ec4899' },
        textStyle: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 9 : 11 },
      },
      {
        type: 'inside',
      },
    ],
    series,
  };

  chartInstance.setOption(option, true);
}

function handleResize() {
  chartInstance?.resize();
}

function exportImage() {
  if (!chartInstance) return;
  const url = chartInstance.getDataURL({
    type: 'png',
    pixelRatio: 2,
    backgroundColor: props.darkMode ? '#0f172a' : '#ffffff',
  });
  const a = document.createElement('a');
  a.href = url;
  a.download = `FeatherAqua-HRT-Simulation-${timeWindow.value}-${formatTimeH(Date.now() / 3600000, 'yyyyMMdd_HHmm')}.png`;
  a.click();
}

watch(
  () => [
    props.events,
    timeWindow.value,
    showBreakdown.value,
    showCpa.value,
    showNowLine.value,
    showTargetRange.value,
    targetRangeMode.value,
    customMin.value,
    customMax.value,
    showEventMarkers.value,
    props.darkMode
  ],
  () => {
    nextTick(() => {
      updateChartOptions();
    });
  },
  { deep: true }
);

onMounted(() => {
  nextTick(() => {
    initChart();
    window.addEventListener('resize', handleResize);
    // Refresh current time every minute
    timer = setInterval(() => {
      nowTimestamp.value = Date.now();
    }, 60000);
  });
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
  window.removeEventListener('resize', handleResize);
  chartInstance?.dispose();
});
</script>

<template>
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-5 flex flex-col gap-3.5 sm:gap-4">
    <!-- Chart Header & Action Toolbar -->
    <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 border-b border-slate-100 dark:border-slate-800/80 pb-3">
      <!-- Top/Left: Time Window Selectors (Smooth horizontal scroll on mobile) -->
      <div class="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl overflow-x-auto no-scrollbar shrink-0">
        <span class="text-xs font-semibold px-2 text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
          <Calendar class="w-3.5 h-3.5" /> 范围
        </span>
        <button
          v-for="opt in (['1d', '7d', '15d', '30d', 'all'] as const)"
          :key="opt"
          @click="timeWindow = opt"
          class="px-2.5 sm:px-3 py-1 text-xs font-medium rounded-lg transition-all shrink-0"
          :class="timeWindow === opt 
            ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm font-semibold' 
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
        >
          {{ opt === 'all' ? '全部' : opt.toUpperCase() }}
        </button>
      </div>

      <!-- Bottom/Right: Toggles & Target Customization (Horizontal scroll on mobile) -->
      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        <!-- "Now" Line Toggle -->
        <button
          @click="showNowLine = !showNowLine"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all shrink-0"
          :class="showNowLine 
            ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 font-semibold' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
          title="开关图表上的【现在】垂直标线"
        >
          <Clock class="w-3.5 h-3.5 text-rose-500" />
          <span>“现在”线</span>
        </button>

        <!-- Target Range Dropdown Button -->
        <div class="relative shrink-0">
          <button
            @click="isTargetMenuOpen = !isTargetMenuOpen"
            class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all"
            :class="showTargetRange 
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 font-medium' 
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
          >
            <SlidersHorizontal class="w-3.5 h-3.5" />
            <span>目标: {{ activeTargetRange.min }}~{{ activeTargetRange.max }}</span>
            <ChevronDown class="w-3 h-3 ml-0.5 opacity-70" />
          </button>

          <!-- Target Range Menu Popover -->
          <div
            v-if="isTargetMenuOpen"
            class="absolute left-0 sm:right-0 sm:left-auto top-full mt-2 w-72 sm:w-64 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-40 text-xs space-y-2.5"
          >
            <div class="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200">
              <span>定制 E2 目标浓度区间</span>
              <label class="flex items-center gap-1.5 cursor-pointer text-slate-500">
                <input type="checkbox" v-model="showTargetRange" class="rounded text-emerald-600" />
                <span>显示</span>
              </label>
            </div>

            <!-- Presets -->
            <div class="space-y-1">
              <label
                class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer"
                :class="targetRangeMode === '100-200' ? 'bg-emerald-50/70 dark:bg-emerald-950/40 font-semibold text-emerald-700 dark:text-emerald-300' : ''"
              >
                <input type="radio" value="100-200" v-model="targetRangeMode" class="text-emerald-600" />
                <span>100 ~ 200 pg/mL <span class="text-[10px] text-slate-400">(WPATH标准)</span></span>
              </label>

              <label
                class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer"
                :class="targetRangeMode === '50-150' ? 'bg-emerald-50/70 dark:bg-emerald-950/40 font-semibold text-emerald-700 dark:text-emerald-300' : ''"
              >
                <input type="radio" value="50-150" v-model="targetRangeMode" class="text-emerald-600" />
                <span>50 ~ 150 pg/mL <span class="text-[10px] text-slate-400">(保守维持)</span></span>
              </label>

              <label
                class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/50 cursor-pointer"
                :class="targetRangeMode === 'custom' ? 'bg-emerald-50/70 dark:bg-emerald-950/40 font-semibold text-emerald-700 dark:text-emerald-300' : ''"
              >
                <input type="radio" value="custom" v-model="targetRangeMode" class="text-emerald-600" />
                <span>自定义区间...</span>
              </label>
            </div>

            <!-- Custom Inputs -->
            <div v-if="targetRangeMode === 'custom'" class="pt-1 flex items-center gap-2">
              <div class="flex-1">
                <span class="text-[10px] text-slate-400 block mb-0.5">下限 (Min)</span>
                <input
                  type="number"
                  v-model.number="customMin"
                  class="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                />
              </div>
              <span class="text-slate-400 pt-3">~</span>
              <div class="flex-1">
                <span class="text-[10px] text-slate-400 block mb-0.5">上限 (Max)</span>
                <input
                  type="number"
                  v-model.number="customMax"
                  class="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                />
              </div>
            </div>

            <div class="pt-1 flex justify-end">
              <button
                @click="isTargetMenuOpen = false"
                class="px-3 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 rounded-lg text-slate-700 dark:text-slate-200 text-xs"
              >
                完成
              </button>
            </div>
          </div>
        </div>

        <!-- Route Breakdown -->
        <button
          @click="showBreakdown = !showBreakdown"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all shrink-0"
          :class="showBreakdown 
            ? 'border-pink-300 bg-pink-50 text-pink-700 dark:border-pink-800 dark:bg-pink-950/50 dark:text-pink-300 font-medium' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <Layers class="w-3.5 h-3.5" /> 途积分拆
        </button>

        <!-- CPA Curve -->
        <button
          @click="showCpa = !showCpa"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all shrink-0"
          :class="showCpa 
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 font-medium' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <Sparkles class="w-3.5 h-3.5" /> CPA曲线
        </button>

        <!-- Event Markers -->
        <button
          @click="showEventMarkers = !showEventMarkers"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          title="用药标记点"
        >
          {{ showEventMarkers ? '隐藏标记' : '显示标记' }}
        </button>

        <!-- Export Image -->
        <button
          @click="exportImage"
          class="flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-all shrink-0"
          title="导出高清图表PNG"
        >
          <Download class="w-3.5 h-3.5" /> 导出图片
        </button>
      </div>
    </div>

    <!-- Active Window Stats Bar with "Now" Snapshot -->
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3 bg-slate-50/80 dark:bg-slate-800/40 p-2.5 sm:p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs">
      <!-- Now snapshot: Full width on mobile -->
      <div class="col-span-2 sm:col-span-1 border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-slate-700 pb-2 sm:pb-0 sm:pr-2 flex items-center justify-between sm:block">
        <div>
          <div class="text-rose-500 font-bold flex items-center gap-1">
            <Clock class="w-3 h-3" /> “现在”此刻估算
          </div>
          <div class="text-base sm:text-lg font-black text-rose-600 dark:text-rose-400 mt-0.5">
            {{ currentNowConcentration.e2.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">pg/mL</span>
          </div>
        </div>
        <div class="text-right sm:text-left text-[11px] text-slate-500 dark:text-slate-400 sm:mt-0.5">
          <span class="font-medium">CPA:</span> {{ currentNowConcentration.cpa.toFixed(1) }} ng/mL
        </div>
      </div>

      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">E2 平均浓度 (C_avg)</div>
        <div class="text-sm sm:text-base font-bold text-pink-600 dark:text-pink-400 mt-0.5">
          {{ windowStats.e2Avg.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">pg/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">E2 峰谷 (Max / Min)</div>
        <div class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5">
          {{ windowStats.e2Max.toFixed(0) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.e2Min.toFixed(0) }} <span class="text-[11px] font-normal text-slate-500">pg/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">CPA 平均浓度 (C_avg)</div>
        <div class="text-sm sm:text-base font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
          {{ windowStats.cpaAvg.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">ng/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">CPA 峰谷 (Max / Min)</div>
        <div class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5">
          {{ windowStats.cpaMax.toFixed(1) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.cpaMin.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">ng/mL</span>
        </div>
      </div>
    </div>

    <!-- Chart Canvas Container & Empty State Guide -->
    <div class="relative w-full h-[340px] sm:h-[480px]">
      <div ref="chartContainer" class="w-full h-full"></div>

      <!-- Empty State Guide Overlay -->
      <div
        v-if="events.length === 0"
        class="absolute inset-0 flex flex-col items-center justify-center bg-white/75 dark:bg-slate-900/80 backdrop-blur-[2px] rounded-2xl p-4 sm:p-6 text-center z-10"
      >
        <div class="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-pink-100 dark:bg-pink-900/40 text-pink-500 flex items-center justify-center mb-2.5 shadow-inner">
          <Pill class="w-6 h-6 sm:w-7 sm:h-7" />
        </div>
        <h4 class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1">
          当前暂无用药记录
        </h4>
        <p class="text-xs text-slate-500 dark:text-slate-400 max-w-sm mb-4 leading-relaxed">
          您可以直接录入个人用药记录，或导入现有的 JSON 历史文件；也可以随时载入示例数据体验模拟效果。
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2">
          <button
            @click="emit('openAdd')"
            class="px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all flex items-center gap-1.5"
          >
            <Plus class="w-3.5 h-3.5" /> 录入第一条用药
          </button>
          <button
            @click="emit('openImport')"
            class="px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-all flex items-center gap-1.5"
          >
            <Upload class="w-3.5 h-3.5" /> 导入用药记录 (JSON)
          </button>
          <button
            @click="emit('loadExample')"
            class="px-3 py-1.5 text-xs font-medium rounded-xl text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 transition-all flex items-center gap-1"
          >
            <Sparkles class="w-3.5 h-3.5" /> 载入示例演示
          </button>
        </div>
      </div>
    </div>
  </div>

</template>
