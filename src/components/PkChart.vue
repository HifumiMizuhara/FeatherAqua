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
  Eye,
  EyeOff,
  Maximize2
} from 'lucide-vue-next';

const props = defineProps<{
  events: DoseEvent[];
  darkMode?: boolean;
}>();

const chartContainer = ref<HTMLDivElement | null>(null);
let chartInstance: echarts.ECharts | null = null;

// Controls
const timeWindow = ref<TimeWindowOption>('7d');
const showBreakdown = ref<boolean>(false);
const showCpa = ref<boolean>(true);
const showTargetRange = ref<boolean>(true);
const showEventMarkers = ref<boolean>(true);

// Simulator instance
const simulator = computed(() => {
  return new PkSimulator(props.events);
});

// Time range calculation
const timeRangeBounds = computed(() => {
  const evs = props.events;
  if (!evs || evs.length === 0) {
    const nowH = Date.now() / (3600 * 1000);
    return { startH: nowH - 168, endH: nowH + 24 };
  }

  const times = evs.map(e => e.timeH);
  const minH = Math.min(...times);
  const maxH = Math.max(...times);

  // Buffer forward 24h to see post-dose kinetics
  const endH = maxH + 24;

  if (timeWindow.value === '1d') {
    return { startH: Math.max(minH, endH - 24 - 12), endH: endH, stepH: 5 / 60 };
  } else if (timeWindow.value === '7d') {
    return { startH: Math.max(minH, endH - 7 * 24), endH: endH, stepH: 15 / 60 };
  } else if (timeWindow.value === '15d') {
    return { startH: Math.max(minH, endH - 15 * 24), endH: endH, stepH: 30 / 60 };
  } else if (timeWindow.value === '30d') {
    return { startH: Math.max(minH, endH - 30 * 24), endH: endH, stepH: 1.0 };
  } else {
    // All
    const spanH = endH - minH;
    const stepH = spanH > 24 * 60 ? 2.0 : spanH > 24 * 30 ? 1.0 : 0.25;
    return { startH: minH - 6, endH: endH, stepH };
  }
});

// Grid simulation data
const simulationPoints = computed<SimPoint[]>(() => {
  const { startH, endH, stepH } = timeRangeBounds.value;
  return simulator.value.simulateGrid(startH, endH, stepH);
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

  const timestamps = pts.map(p => p.timestampMs);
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
    markLine: showTargetRange.value ? {
      silent: true,
      symbol: 'none',
      data: [
        {
          name: 'WPATH推荐谷浓度下限 (100 pg/mL)',
          yAxis: 100,
          lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
          label: { position: 'insideEndTop', formatter: '{b}', color: '#10b981', fontSize: 11 }
        },
        {
          name: 'WPATH推荐谷浓度上限 (200 pg/mL)',
          yAxis: 200,
          lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
          label: { position: 'insideEndTop', formatter: '{b}', color: '#10b981', fontSize: 11 }
        }
      ]
    } : undefined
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

  const option: echarts.EChartsOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: 'cross',
        crossStyle: { color: isDark ? '#64748b' : '#94a3b8' },
      },
      backgroundColor: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)',
      borderColor: isDark ? '#334155' : '#e2e8f0',
      borderWidth: 1,
      textStyle: { color: isDark ? '#f1f5f9' : '#0f172a' },
      formatter: (params: any) => {
        if (!Array.isArray(params) || params.length === 0) return '';
        const timestamp = params[0].value[0];
        const dateStr = formatTimeH(timestamp / (3600 * 1000), 'yyyy-MM-dd HH:mm');
        let html = `<div class="font-medium text-xs text-slate-500 mb-1">${dateStr}</div>`;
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
      right: 16,
      textStyle: {
        color: isDark ? '#cbd5e1' : '#475569',
        fontSize: 12,
      },
      icon: 'roundRect',
    },
    grid: {
      left: '4%',
      right: '4%',
      top: 48,
      bottom: 60,
      containLabel: true,
    },
    xAxis: {
      type: 'time',
      boundaryGap: ['0%', '0%'],
      axisLine: { lineStyle: { color: isDark ? '#334155' : '#cbd5e1' } },
      axisLabel: {
        color: isDark ? '#94a3b8' : '#64748b',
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
        name: '雌二醇 E2 (pg/mL)',
        nameTextStyle: {
          color: '#ec4899',
          padding: [0, 0, 0, 10],
          fontSize: 12,
          fontWeight: 'bold',
        },
        position: 'left',
        axisLine: { show: true, lineStyle: { color: '#ec4899' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b' },
        splitLine: {
          show: true,
          lineStyle: {
            color: isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.8)',
          },
        },
      },
      {
        type: 'value',
        name: '抗雄 CPA (ng/mL)',
        nameTextStyle: {
          color: '#6366f1',
          padding: [0, 10, 0, 0],
          fontSize: 12,
          fontWeight: 'bold',
        },
        position: 'right',
        show: showCpa.value,
        axisLine: { show: true, lineStyle: { color: '#6366f1' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b' },
        splitLine: { show: false },
      },
    ],
    dataZoom: [
      {
        type: 'slider',
        show: true,
        bottom: 8,
        height: 20,
        borderColor: 'transparent',
        backgroundColor: isDark ? '#1e293b' : '#f1f5f9',
        fillerColor: isDark ? 'rgba(236, 72, 153, 0.25)' : 'rgba(236, 72, 153, 0.2)',
        handleStyle: { color: '#ec4899' },
        textStyle: { color: isDark ? '#94a3b8' : '#64748b' },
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
  a.download = `HRT-PK-Simulation-${timeWindow.value}-${formatTimeH(Date.now() / 3600000, 'yyyyMMdd_HHmm')}.png`;
  a.click();
}

watch(
  () => [props.events, timeWindow.value, showBreakdown.value, showCpa.value, showTargetRange.value, showEventMarkers.value, props.darkMode],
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
  });
});

onUnmounted(() => {
  window.removeEventListener('resize', handleResize);
  chartInstance?.dispose();
});
</script>

<template>
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col gap-4">
    <!-- Chart Header & Action Toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/80 pb-3">
      <!-- Left: Time Window Selectors -->
      <div class="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
        <span class="text-xs font-semibold px-2 text-slate-500 dark:text-slate-400 flex items-center gap-1">
          <Calendar class="w-3.5 h-3.5" /> 范围
        </span>
        <button
          v-for="opt in (['1d', '7d', '15d', '30d', 'all'] as const)"
          :key="opt"
          @click="timeWindow = opt"
          class="px-3 py-1 text-xs font-medium rounded-lg transition-all"
          :class="timeWindow === opt 
            ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm font-semibold' 
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
        >
          {{ opt === 'all' ? '全部' : opt.toUpperCase() }}
        </button>
      </div>

      <!-- Right: Toggles & Export -->
      <div class="flex flex-wrap items-center gap-2">
        <button
          @click="showBreakdown = !showBreakdown"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all"
          :class="showBreakdown 
            ? 'border-pink-300 bg-pink-50 text-pink-700 dark:border-pink-800 dark:bg-pink-950/50 dark:text-pink-300 font-medium' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <Layers class="w-3.5 h-3.5" /> 途积分拆
        </button>

        <button
          @click="showCpa = !showCpa"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all"
          :class="showCpa 
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 font-medium' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <Sparkles class="w-3.5 h-3.5" /> CPA曲线
        </button>

        <button
          @click="showTargetRange = !showTargetRange"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all"
          :class="showTargetRange 
            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 font-medium' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
          title="WPATH 目标区间 (100-200 pg/mL)"
        >
          目标区间
        </button>

        <button
          @click="showEventMarkers = !showEventMarkers"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
          title="用药标记点"
        >
          {{ showEventMarkers ? '隐藏标记' : '显示标记' }}
        </button>

        <button
          @click="exportImage"
          class="flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-all"
          title="导出高清图表PNG"
        >
          <Download class="w-3.5 h-3.5" /> 导出图片
        </button>
      </div>
    </div>

    <!-- Active Window Stats Bar -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/70 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs">
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">E2 平均浓度 (C_avg)</div>
        <div class="text-base font-bold text-pink-600 dark:text-pink-400 mt-0.5">
          {{ windowStats.e2Avg.toFixed(1) }} <span class="text-xs font-normal text-slate-500">pg/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">E2 峰谷极值 (Max / Min)</div>
        <div class="text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5">
          {{ windowStats.e2Max.toFixed(0) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.e2Min.toFixed(0) }} <span class="text-xs font-normal text-slate-500">pg/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">CPA 平均浓度 (C_avg)</div>
        <div class="text-base font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
          {{ windowStats.cpaAvg.toFixed(1) }} <span class="text-xs font-normal text-slate-500">ng/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">CPA 峰谷极值 (Max / Min)</div>
        <div class="text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5">
          {{ windowStats.cpaMax.toFixed(1) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.cpaMin.toFixed(1) }} <span class="text-xs font-normal text-slate-500">ng/mL</span>
        </div>
      </div>
    </div>

    <!-- Chart Canvas Container -->
    <div ref="chartContainer" class="w-full h-[430px] sm:h-[480px]"></div>
  </div>
</template>
