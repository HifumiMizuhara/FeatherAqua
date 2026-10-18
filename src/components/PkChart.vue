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
  Pill,
  X,
  Check,
  TrendingDown,
  AlertCircle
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
const futureHours = ref<number>(48); // Future projection extension: 24h, 48h, 72h, 168h, 336h
const showBreakdown = ref<boolean>(false);
const showCpa = ref<boolean>(true);
const showNowLine = ref<boolean>(true);
const showEventMarkers = ref<boolean>(true);

// Target Range Customization Modal
const showTargetRange = ref<boolean>(true);
const targetRangeMode = ref<'100-200' | '50-150' | '200-300' | 'custom'>('100-200');
const customMin = ref<number>(80);
const customMax = ref<number>(220);
const isTargetModalOpen = ref<boolean>(false);

const activeTargetRange = computed(() => {
  if (targetRangeMode.value === '100-200') {
    return { min: 100, max: 200, label: '100 ~ 200 pg/mL (WPATH标准)' };
  } else if (targetRangeMode.value === '50-150') {
    return { min: 50, max: 150, label: '50 ~ 150 pg/mL (保守/维持)' };
  } else if (targetRangeMode.value === '200-300') {
    return { min: 200, max: 300, label: '200 ~ 300 pg/mL (单药高雌)' };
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
  const fH = Number(futureHours.value) || 48;

  if (!evs || evs.length === 0) {
    return { startH: nowH - 168, endH: nowH + fH, stepH: 15 / 60 };
  }

  const times = evs.map(e => e.timeH);
  const minEventH = Math.min(...times);
  const maxEventH = Math.max(...times);

  // If now is reasonably close to events (within 120 days), center/anchor around now
  const isNowRelevant = Math.abs(nowH - maxEventH) < 24 * 120;
  const anchorH = isNowRelevant ? nowH : maxEventH;

  if (timeWindow.value === '1d') {
    // 24 hours back, future extension for planning (at least max(fH, 24))
    const extH = Math.max(fH, 24);
    return {
      startH: anchorH - 24,
      endH: anchorH + extH,
      stepH: extH > 48 ? 15 / 60 : 5 / 60,
    };
  } else if (timeWindow.value === '7d') {
    const extH = Math.max(fH, 48);
    return {
      startH: anchorH - 7 * 24,
      endH: anchorH + extH,
      stepH: 15 / 60,
    };
  } else if (timeWindow.value === '15d') {
    const extH = Math.max(fH, 72);
    return {
      startH: anchorH - 15 * 24,
      endH: anchorH + extH,
      stepH: 30 / 60,
    };
  } else if (timeWindow.value === '30d') {
    const extH = Math.max(fH, 168);
    return {
      startH: anchorH - 30 * 24,
      endH: anchorH + extH,
      stepH: 1.0,
    };
  } else {
    // All
    const startH = Math.min(minEventH - 6, anchorH - 24);
    const endH = Math.max(maxEventH, anchorH) + fH;
    const spanH = endH - startH;
    const stepH = spanH > 24 * 90 ? 2.0 : spanH > 24 * 30 ? 1.0 : 0.25;
    return { startH, endH, stepH };
  }
});

// Clinical & frequency planning calculation
const futurePlanning = computed(() => {
  const nowH = nowTimestamp.value / (3600 * 1000);
  const targetMin = activeTargetRange.value.min;
  const targetMax = activeTargetRange.value.max;
  const currentE2 = simulator.value.concentrationAt(nowH);
  const fH = Number(futureHours.value) || 48;

  let dropBelowH: number | null = null;
  let minFutureE2 = currentE2;
  let minFutureH = nowH;
  let maxFutureE2 = currentE2;

  // Dense forward sampling to detect when curve dips below targetMin
  const sampleCount = Math.min(Math.max(Math.round(fH * 6), 120), 600); // ~10 min steps
  const dt = fH / sampleCount;

  for (let i = 1; i <= sampleCount; i++) {
    const t = nowH + i * dt;
    const c = simulator.value.concentrationAt(t);
    if (c < minFutureE2) {
      minFutureE2 = c;
      minFutureH = t;
    }
    if (c > maxFutureE2) {
      maxFutureE2 = c;
    }
    if (currentE2 >= targetMin && c < targetMin && dropBelowH === null) {
      dropBelowH = t;
    }
  }

  let dropTimeDiffStr = '';
  let dropTimeFormatted = '';
  if (dropBelowH !== null) {
    const diffHours = dropBelowH - nowH;
    dropTimeFormatted = formatTimeH(dropBelowH, 'MM-dd HH:mm');
    if (diffHours < 24) {
      dropTimeDiffStr = `${diffHours.toFixed(1)}小时后`;
    } else {
      const days = (diffHours / 24).toFixed(1);
      dropTimeDiffStr = `${days}天后 (${diffHours.toFixed(0)}小时)`;
    }
  }

  return {
    currentE2,
    targetMin,
    targetMax,
    futureHours: fH,
    dropBelowH,
    dropTimeDiffStr,
    dropTimeFormatted,
    minFutureE2,
    minFutureH,
    minFutureFormatted: formatTimeH(minFutureH, 'MM-dd HH:mm'),
    maxFutureE2,
    isCurrentlyBelow: currentE2 < targetMin,
    neverDropsInWindow: currentE2 >= targetMin && dropBelowH === null,
  };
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
        const diffMs = timestamp - nowMs;
        const diffHours = diffMs / (3600 * 1000);
        const isNearNow = Math.abs(diffMs) < 6 * 60 * 1000;
        const isFuture = diffMs >= 6 * 60 * 1000;

        let badgeHtml = '';
        if (isNearNow) {
          badgeHtml = '<span class="px-1.5 py-0.5 bg-rose-500 text-white rounded text-[10px] font-bold">现在</span>';
        } else if (isFuture) {
          const futureTag = diffHours < 24 ? `+${diffHours.toFixed(1)}h` : `+${(diffHours / 24).toFixed(1)}d`;
          badgeHtml = `<span class="px-1.5 py-0.5 bg-indigo-500 text-white rounded text-[10px] font-bold">未来预测 (${futureTag})</span>`;
        }

        let html = `
          <div class="flex items-center justify-between gap-3 text-xs mb-1.5 border-b border-slate-200/60 dark:border-slate-700/60 pb-1">
            <span class="font-medium text-slate-500">${dateStr}</span>
            ${badgeHtml}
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
          return `${m}-${day}\n${hh}:${mm}`;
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
    futureHours.value,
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
    <div class="flex flex-col gap-2.5 border-b border-slate-100 dark:border-slate-800/80 pb-3">
      <!-- Row 1: Time Window & Future Projection Extenders -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <!-- History / Window Scope -->
        <div class="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl overflow-x-auto no-scrollbar shrink-0">
          <span class="text-xs font-semibold px-2 text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
            <Calendar class="w-3.5 h-3.5" /> 历史视野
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
            {{ opt === 'all' ? '全部历史' : opt.toUpperCase() }}
          </button>
        </div>

        <!-- Future Extension Selector -->
        <div class="flex items-center gap-1 bg-indigo-50/80 dark:bg-indigo-950/40 p-1 rounded-xl border border-indigo-100 dark:border-indigo-900/50 overflow-x-auto no-scrollbar shrink-0">
          <span class="text-xs font-semibold px-2 text-indigo-600 dark:text-indigo-400 flex items-center gap-1 shrink-0">
            <Clock class="w-3.5 h-3.5" /> 未来预测
          </span>
          <button
            v-for="fh in [
              { label: '+24h', val: 24, tip: '预测未来1天' },
              { label: '+48h', val: 48, tip: '预测未来2天' },
              { label: '+3天', val: 72, tip: '预测未来3天' },
              { label: '+7天', val: 168, tip: '预测未来7天' },
              { label: '+14天', val: 336, tip: '预测未来14天' },
            ]"
            :key="fh.val"
            @click="futureHours = fh.val"
            :title="fh.tip"
            class="px-2 sm:px-2.5 py-1 text-xs font-medium rounded-lg transition-all shrink-0"
            :class="futureHours === fh.val
              ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-sm font-bold'
              : 'text-indigo-600/80 dark:text-indigo-400/80 hover:text-indigo-900 dark:hover:text-white'"
          >
            {{ fh.label }}
          </button>
        </div>
      </div>

      <!-- Row 2: Toggles & Target Customization Trigger -->
      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        <!-- Target Range Modal Button (Opens full bottom-sheet / modal to prevent overflow clipping on mobile) -->
        <button
          @click="isTargetModalOpen = true"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all shrink-0 shadow-sm"
          :class="showTargetRange 
            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 font-semibold' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <SlidersHorizontal class="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>目标: {{ activeTargetRange.min }}~{{ activeTargetRange.max }} pg/mL</span>
          <ChevronDown class="w-3 h-3 ml-0.5 opacity-70" />
        </button>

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

        <!-- Route Breakdown -->
        <button
          @click="showBreakdown = !showBreakdown"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all shrink-0"
          :class="showBreakdown 
            ? 'border-pink-300 bg-pink-50 text-pink-700 dark:border-pink-800 dark:bg-pink-950/50 dark:text-pink-300 font-semibold' 
            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <Layers class="w-3.5 h-3.5" /> 途积分拆
        </button>

        <!-- CPA Curve -->
        <button
          @click="showCpa = !showCpa"
          class="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border transition-all shrink-0"
          :class="showCpa 
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 font-semibold' 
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

    <!-- Frequency Planning Guide Card (Clinical Trough & Re-dose Advice) -->
    <div
      v-if="events.length > 0"
      class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-gradient-to-r from-pink-50/70 via-indigo-50/50 to-slate-50/70 dark:from-pink-950/20 dark:via-indigo-950/20 dark:to-slate-800/40 rounded-xl border border-pink-100/80 dark:border-pink-900/40 text-xs shadow-sm"
    >
      <div class="flex items-start sm:items-center gap-2.5">
        <div class="w-6 h-6 rounded-lg bg-pink-100 dark:bg-pink-900/60 text-pink-600 dark:text-pink-300 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
          <Sparkles class="w-3.5 h-3.5" />
        </div>
        <div class="text-slate-700 dark:text-slate-300 leading-relaxed">
          <span class="font-bold text-slate-900 dark:text-slate-100 mr-1">用药频次规划建议:</span>
          <template v-if="futurePlanning.isCurrentlyBelow">
            <span class="text-amber-600 dark:text-amber-400 font-semibold">
              当前实时浓度 ({{ currentNowConcentration.e2.toFixed(1) }} pg/mL) 低于目标下限 ({{ futurePlanning.targetMin }} pg/mL)，建议遵照医嘱按时补药。
            </span>
          </template>
          <template v-else-if="futurePlanning.dropBelowH !== null">
            <span>
              预计浓度将于 <strong class="text-pink-600 dark:text-pink-400 font-bold">{{ futurePlanning.dropTimeFormatted }}</strong> (约 <strong class="text-pink-600 dark:text-pink-400 font-bold">{{ futurePlanning.dropTimeDiffStr }}</strong>) 跌破目标下限 {{ futurePlanning.targetMin }} pg/mL，建议在此时间前安排下一次服药以平抑低谷。
            </span>
          </template>
          <template v-else>
            <span class="text-emerald-700 dark:text-emerald-300 font-medium">
              在未来 {{ futurePlanning.futureHours }} 小时内浓度均稳定维持在目标下限 ({{ futurePlanning.targetMin }} pg/mL) 之上，当前频次维持效果良好。
            </span>
          </template>
        </div>
      </div>

      <div class="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-pink-100/60 dark:border-pink-900/30">
        <span>未来最低谷值预估:</span>
        <span class="font-bold text-slate-800 dark:text-slate-200">{{ futurePlanning.minFutureE2.toFixed(1) }} pg/mL</span>
        <span class="text-[10px] text-slate-400">({{ futurePlanning.minFutureFormatted }})</span>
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

  <!-- Target Range Customization Modal / Bottom Sheet (Teleported to body to avoid overflow clipping on mobile) -->
  <Teleport to="body">
    <div
      v-if="isTargetModalOpen"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      @click.self="isTargetModalOpen = false"
    >
      <div
        class="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4 max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden"
      >
        <!-- Modal Header -->
        <div class="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold">
              <SlidersHorizontal class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">设定 E2 目标浓度区间</h3>
              <p class="text-xs text-slate-500">图表将呈现绿色高亮目标带及上下限标线</p>
            </div>
          </div>
          <button
            @click="isTargetModalOpen = false"
            class="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Modal Body (Scrollable) -->
        <div class="space-y-3.5 overflow-y-auto pr-1">
          <!-- Toggle switch -->
          <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div>
              <div class="text-xs font-semibold text-slate-800 dark:text-slate-200">启用图表目标区间指示</div>
              <div class="text-[11px] text-slate-500">在曲线背景呈现半透明绿色范围与数值标线</div>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" v-model="showTargetRange" class="sr-only peer" />
              <div class="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
            </label>
          </div>

          <!-- Presets -->
          <div class="space-y-2">
            <label class="text-xs font-semibold text-slate-500 dark:text-slate-400 block">参考标准预设方案</label>
            
            <label
              class="flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all"
              :class="targetRangeMode === '100-200' 
                ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 shadow-sm' 
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'"
            >
              <div class="flex items-center gap-2.5">
                <input type="radio" value="100-200" v-model="targetRangeMode" class="text-emerald-600" />
                <div>
                  <div class="text-xs font-bold">100 ~ 200 pg/mL</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">WPATH / 美国内分泌学会 / 国际跨性别诊疗推荐标准</div>
                </div>
              </div>
            </label>

            <label
              class="flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all"
              :class="targetRangeMode === '50-150' 
                ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 shadow-sm' 
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'"
            >
              <div class="flex items-center gap-2.5">
                <input type="radio" value="50-150" v-model="targetRangeMode" class="text-emerald-600" />
                <div>
                  <div class="text-xs font-bold">50 ~ 150 pg/mL</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">保守起始 / 维持期 / 术后低剂量平稳维持</div>
                </div>
              </div>
            </label>

            <label
              class="flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all"
              :class="targetRangeMode === '200-300' 
                ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 shadow-sm' 
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'"
            >
              <div class="flex items-center gap-2.5">
                <input type="radio" value="200-300" v-model="targetRangeMode" class="text-emerald-600" />
                <div>
                  <div class="text-xs font-bold">200 ~ 300 pg/mL</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">单药高雌疗法 (Estrogen Monotherapy，强力抑制促性腺)</div>
                </div>
              </div>
            </label>

            <label
              class="flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all"
              :class="targetRangeMode === 'custom' 
                ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 shadow-sm' 
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'"
            >
              <div class="flex items-center gap-2.5">
                <input type="radio" value="custom" v-model="targetRangeMode" class="text-emerald-600" />
                <div>
                  <div class="text-xs font-bold">自定义个性化区间</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">手动指定适合您个人体质的目标下限与上限</div>
                </div>
              </div>
            </label>
          </div>

          <!-- Custom Inputs -->
          <div v-if="targetRangeMode === 'custom'" class="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 flex items-center gap-3">
            <div class="flex-1">
              <span class="text-[11px] font-semibold text-slate-500 block mb-1">目标下限 (Min)</span>
              <div class="relative">
                <input
                  type="number"
                  v-model.number="customMin"
                  class="w-full pl-2.5 pr-12 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                />
                <span class="absolute right-2 top-2 text-[10px] text-slate-400">pg/mL</span>
              </div>
            </div>
            <span class="text-slate-400 pt-5">~</span>
            <div class="flex-1">
              <span class="text-[11px] font-semibold text-slate-500 block mb-1">目标上限 (Max)</span>
              <div class="relative">
                <input
                  type="number"
                  v-model.number="customMax"
                  class="w-full pl-2.5 pr-12 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                />
                <span class="absolute right-2 top-2 text-[10px] text-slate-400">pg/mL</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Confirm Button -->
        <div class="pt-2 border-t border-slate-100 dark:border-slate-800 shrink-0">
          <button
            @click="isTargetModalOpen = false"
            class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-semibold text-xs sm:text-sm rounded-xl shadow transition-all flex items-center justify-center gap-1.5"
          >
            <Check class="w-4 h-4" /> 确定并应用区间
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
