<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import * as echarts from 'echarts';
import { t, locale } from '../i18n';
import { normalizeRoute } from '../pk/pk_model';
import { createSimulator, type CalibrationSettings } from '../pk/factory';
import { convertToPgMl } from '../pk/calibration';
import { DoseEvent, LabResult, SimPoint, TimeWindowOption } from '../types';
import { formatTimeH, timeHToDate, ROUTE_LABELS } from '../utils/formatters';
import {
  Calendar,
  Layers,
  Sparkles,
  Download,
  Crosshair,
  SlidersHorizontal,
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
  labs: LabResult[];
  calibration: CalibrationSettings;
  darkMode?: boolean;
}>();

const emit = defineEmits<{
  (e: 'openAdd'): void;
  (e: 'openImport'): void;
  (e: 'loadExample'): void;
}>();

const chartContainer = ref<HTMLDivElement | null>(null);
let chartInstance: echarts.ECharts | null = null;
let resizeObserver: ResizeObserver | null = null;

// Controls
const timeWindow = ref<TimeWindowOption>('7d');
const futureHours = ref<number>(48); // Future projection extension: 24h, 48h, 72h, 168h, 336h
const showBreakdown = ref<boolean>(false);
const showCpa = ref<boolean>(true);
const showDcdt = ref<boolean>(false);
const showNowLine = ref<boolean>(true);
const showEventMarkers = ref<boolean>(true);
const showCi = ref<boolean>(true);

// Target Range Customization Modal
const showTargetRange = ref<boolean>(true);
const targetRangeMode = ref<'100-200' | '50-150' | '200-300' | 'custom'>('100-200');
const customMin = ref<number>(80);
const customMax = ref<number>(220);
const isSettingsOpen = ref<boolean>(false);

// グラフ設定シート用の定義
const FUTURE_OPTIONS = [24, 48, 72, 168, 336] as const;
const futureLabel = (h: number) => t('chart.futureDays', { days: h / 24 });
const DISPLAY_TOGGLES = [
  { key: 'now', r: showNowLine, label: 'chart.nowLine' },
  { key: 'cpa', r: showCpa, label: 'chart.cpaLine' },
  { key: 'breakdown', r: showBreakdown, label: 'chart.breakdown' },
  { key: 'dcdt', r: showDcdt, label: 'chart.rateLine' },
  { key: 'markers', r: showEventMarkers, label: 'chart.markers' },
  { key: 'ci', r: showCi, label: 'lab.confidenceLabel' },
] as const;

const activeTargetRange = computed(() => {
  if (targetRangeMode.value === '100-200') {
    return { min: 100, max: 200, label: t('chart.standardRange') };
  } else if (targetRangeMode.value === '50-150') {
    return { min: 50, max: 150, label: t('chart.conservativeRange') };
  } else if (targetRangeMode.value === '200-300') {
    return { min: 200, max: 300, label: t('chart.monoRange') };
  } else {
    const rawMin = Math.max(0, Number(customMin.value) || 0);
    const rawMax = Math.max(0, Number(customMax.value) || 300);
    const min = Math.min(rawMin, rawMax);
    const max = Math.max(rawMin, rawMax);
    return { min, max, label: t('chart.customRange', { min, max }) };
  }
});

// Simulator instance
const simulator = computed(() => {
  return createSimulator(props.events, props.labs, props.calibration);
});

// Current Reference Time (Now)
const nowTimestamp = ref<number>(Date.now());
// Update now periodically (every 1 min)
let timer: any = null;

// Time range calculation
const timeRangeBounds = computed(() => {
  const evs = simulator.value.events;
  const nowH = nowTimestamp.value / (3600 * 1000);
  const fH = Number(futureHours.value) || 48;

  if (!evs || evs.length === 0) {
    return { startH: nowH - 168, endH: nowH + fH, stepH: 15 / 60 };
  }

  const minEventH = evs[0].timeH;
  const maxEventH = evs[evs.length - 1].timeH;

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

// Pre-sampled future trajectory (decoupled from target range inputs to avoid re-simulating on target slider/input change)
const futureTrajectory = computed(() => {
  const sim = simulator.value;
  const nowH = nowTimestamp.value / (3600 * 1000);
  const currentE2 = sim.concentrationAt(nowH);
  const currentDcdt = sim.dCdtAt(nowH);
  const fH = Number(futureHours.value) || 48;

  let minFutureE2 = currentE2;
  let minFutureH = nowH;
  let maxFutureE2 = currentE2;
  let peakFutureE2 = currentE2;
  let peakFutureH = nowH;
  let peakFound = false;

  const sampleCount = Math.min(Math.max(Math.round(fH * 6), 120), 600); // ~10 min steps
  const dt = fH / sampleCount;
  let prevC = currentE2;
  const samples = new Array<{ t: number; c: number }>(sampleCount);

  for (let i = 1; i <= sampleCount; i++) {
    const t = nowH + i * dt;
    const c = sim.concentrationAt(t);
    samples[i - 1] = { t, c };
    if (c < minFutureE2) {
      minFutureE2 = c;
      minFutureH = t;
    }
    if (c > maxFutureE2) {
      maxFutureE2 = c;
    }
    // Detect first peak transition (rate turns negative) if currently rising
    if (!peakFound && c < prevC && prevC > currentE2 + 0.5) {
      peakFutureE2 = prevC;
      peakFutureH = nowH + (i - 1) * dt;
      peakFound = true;
    }
    prevC = c;
  }

  return {
    nowH,
    currentE2,
    currentDcdt,
    fH,
    samples,
    minFutureE2,
    minFutureH,
    maxFutureE2,
    peakFound,
    peakFutureE2,
    peakFutureH,
  };
});

// Clinical & frequency planning calculation
const futurePlanning = computed(() => {
  const traj = futureTrajectory.value;
  const {
    nowH,
    currentE2,
    currentDcdt,
    fH,
    samples,
    minFutureE2,
    minFutureH,
    maxFutureE2,
    peakFound,
    peakFutureE2,
    peakFutureH,
  } = traj;
  const targetMin = activeTargetRange.value.min;
  const targetMax = activeTargetRange.value.max;

  let dropBelowH: number | null = null;
  if (currentE2 >= targetMin) {
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].c < targetMin) {
        dropBelowH = samples[i].t;
        break;
      }
    }
  }

  let dropTimeDiffStr = '';
  let dropTimeFormatted = '';
  if (dropBelowH !== null) {
    const diffHours = dropBelowH - nowH;
    dropTimeFormatted = formatTimeH(dropBelowH, 'MM-dd HH:mm');
    if (diffHours < 24) {
      dropTimeDiffStr = t('chart.hoursLater', { n: diffHours.toFixed(1) });
    } else {
      const days = (diffHours / 24).toFixed(1);
      dropTimeDiffStr = t('chart.daysLater', { d: days, h: diffHours.toFixed(0) });
    }
  }

  let peakTimeDiffStr = '';
  let peakTimeFormatted = '';
  if (peakFound) {
    const diffHours = peakFutureH - nowH;
    peakTimeFormatted = formatTimeH(peakFutureH, 'MM-dd HH:mm');
    if (diffHours < 24) {
      peakTimeDiffStr = t('chart.hoursLater', { n: diffHours.toFixed(1) });
    } else {
      const days = (diffHours / 24).toFixed(1);
      peakTimeDiffStr = t('chart.daysLater', { d: days, h: diffHours.toFixed(0) });
    }
  }

  return {
    currentE2,
    currentDcdt,
    currentDcdtStr: `${currentDcdt > 0 ? '+' : ''}${currentDcdt.toFixed(1)}`,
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
    peakFound,
    peakFutureE2,
    peakFutureH,
    peakTimeDiffStr,
    peakTimeFormatted,
    isCurrentlyBelow: currentE2 < targetMin,
    neverDropsInWindow: currentE2 >= targetMin && dropBelowH === null,
  };
});

// Grid simulation data
const simulationPoints = computed<SimPoint[]>(() => {
  const { startH, endH, stepH } = timeRangeBounds.value;
  return simulator.value.simulateGrid(startH, endH, stepH);
});

// Fast O(1) lookup map by timestampMs for tooltip hover
const simulationPointsMap = computed<Map<number, SimPoint>>(() => {
  const m = new Map<number, SimPoint>();
  const pts = simulationPoints.value;
  for (let i = 0; i < pts.length; i++) {
    m.set(pts[i].timestampMs, pts[i]);
  }
  return m;
});

// Current concentrations at "Now"
const peakSentenceHtml = computed(() => {
  const fp = futurePlanning.value;
  const em = (v: string | number) => `<strong class="text-emerald-600 dark:text-emerald-400 font-bold">${v}</strong>`;
  return t('chart.peakPrediction', {
    dcdt: em(fp.currentDcdtStr),
    time: em(fp.peakTimeFormatted),
    diff: fp.peakTimeDiffStr,
    peak: `<strong>~${fp.peakFutureE2.toFixed(0)}</strong>`,
  });
});

const dropSentenceHtml = computed(() => {
  const fp = futurePlanning.value;
  const pk = (v: string | number) => `<strong class="text-pink-600 dark:text-pink-400 font-bold">${v}</strong>`;
  return t('chart.troughPrediction', {
    time: pk(fp.dropTimeFormatted),
    diff: pk(fp.dropTimeDiffStr),
    min: fp.targetMin,
  });
});

const currentNowConcentration = computed(() => {
  const nowH = nowTimestamp.value / (3600 * 1000);
  return {
    e2: simulator.value.concentrationAt(nowH),
    cpa: simulator.value.cpaConcentrationAt(nowH),
    timeStr: formatTimeH(nowH, 'yyyy-MM-dd HH:mm:ss'),
  };
});

// Summary Stats for active window
// Only observed (past) points are used: future predictions decay toward 0 without
// further doses, which would make Min/trough (and Avg) meaningless. Points before the
// first dose are excluded as well, since the pre-treatment baseline is not a trough.
const windowStats = computed(() => {
  const evs = simulator.value.events;
  const nowH = nowTimestamp.value / (3600 * 1000);
  let lowerMs = -Infinity;
  let upperMs = nowTimestamp.value;
  if (evs && evs.length > 0) {
    const firstH = evs[0].timeH;
    const lastH = evs[evs.length - 1].timeH;
    lowerMs = firstH * 3600 * 1000;
    // Same rule as timeRangeBounds: if now is far from the events, stop at the last dose.
    if (Math.abs(nowH - lastH) >= 24 * 120) upperMs = Math.min(upperMs, lastH * 3600 * 1000);
  }
  const pts = simulationPoints.value.filter((p) => p.timestampMs >= lowerMs && p.timestampMs <= upperMs);
  if (pts.length === 0) return { e2Avg: 0, e2Max: 0, e2Min: 0, cpaAvg: 0, cpaMax: 0, cpaMin: 0, dcdtMax: 0, dcdtMin: 0 };
  
  let sumE2 = 0;
  let maxE2 = 0;
  let minE2 = Infinity;
  let sumCpa = 0;
  let maxCpa = 0;
  let minCpa = Infinity;
  let maxDcdt = -Infinity;
  let minDcdt = Infinity;

  for (const p of pts) {
    sumE2 += p.e2Total;
    if (p.e2Total > maxE2) maxE2 = p.e2Total;
    if (p.e2Total < minE2) minE2 = p.e2Total;

    sumCpa += p.cpa;
    if (p.cpa > maxCpa) maxCpa = p.cpa;
    if (p.cpa < minCpa) minCpa = p.cpa;

    const rate = p.e2Dcdt ?? 0;
    if (rate > maxDcdt) maxDcdt = rate;
    if (rate < minDcdt) minDcdt = rate;
  }

  return {
    e2Avg: sumE2 / pts.length,
    e2Max: maxE2,
    e2Min: minE2 === Infinity ? 0 : minE2,
    cpaAvg: sumCpa / pts.length,
    cpaMax: maxCpa,
    cpaMin: minCpa === Infinity ? 0 : minCpa,
    dcdtMax: maxDcdt === -Infinity ? 0 : maxDcdt,
    dcdtMin: minDcdt === Infinity ? 0 : minDcdt,
  };
});

let lastIsMobile = typeof window !== 'undefined' && window.innerWidth < 640;

function initChart() {
  if (!chartContainer.value) return;
  if (chartInstance) {
    chartInstance.dispose();
  }
  lastIsMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  chartInstance = echarts.init(chartContainer.value);
  updateChartOptions();
}

function updateChartOptions() {
  if (!chartInstance) return;

  const isDark = props.darkMode;
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  lastIsMobile = isMobile;
  const pts = simulationPoints.value;
  const ptsMap = simulationPointsMap.value;
  const sim = simulator.value;
  const { startH, endH } = timeRangeBounds.value;
  const nowMs = nowTimestamp.value;

  const e2Data = pts.map(p => [p.timestampMs, Math.round(p.e2Total * 10) / 10]);
  // 校正の 95% 信頼区間 (下限 + 幅 を積み上げて帯にする)
  const hasCi = showCi.value && sim.getCalibration() !== null && pts.some(p => Number.isFinite(p.e2Ci95Low));
  const ciLowData = hasCi ? pts.map(p => [p.timestampMs, Math.round(p.e2Ci95Low * 10) / 10]) : [];
  const ciBandData = hasCi ? pts.map(p => [p.timestampMs, Math.round((p.e2Ci95High - p.e2Ci95Low) * 10) / 10]) : [];
  const cpaData = showCpa.value ? pts.map(p => [p.timestampMs, Math.round(p.cpa * 10) / 10]) : [];
  const dcdtData = showDcdt.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Dcdt * 10) / 10]) : [];

  const slData = showBreakdown.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Sublingual * 10) / 10]) : [];
  const oralData = showBreakdown.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Oral * 10) / 10]) : [];
  const patchData = showBreakdown.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Patch * 10) / 10]) : [];
  const gelData = showBreakdown.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Gel * 10) / 10]) : [];
  const injData = showBreakdown.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Injection * 10) / 10]) : [];

  // Mark points for events in this window (on mobile, simplify to avoid cluttering)
  const eventMarkPoints: any[] = [];
  if (showEventMarkers.value) {
    for (const ev of sim.events) {
      if (ev.timeH >= startH && ev.timeH <= endH) {
        const ms = Math.round(ev.timeH * 3600 * 1000);
        const normR = normalizeRoute(ev.route);
        const routeInfo = ROUTE_LABELS[normR] || { label: ev.route, color: '#ec4899' };
        const labelText = normR === 'patchApply'
          ? t('chart.patchDose', { n: ev.extras?.releaseRateUGPerDay || 50 })
          : normR === 'patchRemove'
          ? t('chart.removePatch')
          : `${ev.ester} ${ev.doseMG}mg`;

        eventMarkPoints.push({
          coord: [ms, sim.concentrationAt(ev.timeH)],
          value: labelText,
          symbolSize: isMobile ? 18 : 32,
          label: {
            show: !isMobile, // Hide text on pin for mobile to prevent dense overlap
            fontSize: 10,
            color: '#fff',
            formatter: (params: any) => params.value,
          },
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
      name: t('chart.now'),
      xAxis: nowMs,
      lineStyle: {
        color: '#f43f5e', // rose-500
        width: 2,
        type: 'dashed',
      },
      label: {
        formatter: t('chart.nowMarker'),
        position: isMobile ? 'insideEndBottom' : 'insideEndTop',
        color: '#f43f5e',
        fontWeight: 'bold',
        fontSize: isMobile ? 10 : 12,
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.92)',
        padding: [2, 5],
        borderRadius: 4,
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
        name: t('chart.lowerLimit', { min }),
        yAxis: min,
        lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
        label: {
          position: isMobile ? 'insideStartTop' : 'insideEndTop',
          formatter: isMobile ? t('chart.lowerShort', { min }) : t('chart.lowerValue', { min }),
          color: '#10b981',
          fontSize: isMobile ? 9 : 11,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
          padding: [2, 5],
          borderRadius: 4,
        },
      },
      {
        name: t('chart.upperLimit', { max }),
        yAxis: max,
        lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
        label: {
          position: isMobile ? 'insideStartTop' : 'insideEndTop',
          formatter: isMobile ? t('chart.upperShort', { max }) : t('chart.upperValue', { max }),
          color: '#10b981',
          fontSize: isMobile ? 9 : 11,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
          padding: [2, 5],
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
            name: t('chart.targetBand'),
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

  if (hasCi) {
    series.push(
      {
        id: '__ci_low',
        name: '__ci_low',
        type: 'line',
        yAxisIndex: 0,
        data: ciLowData,
        stack: '__ci',
        smooth: true,
        showSymbol: false,
        silent: true,
        lineStyle: { opacity: 0 },
        z: 1,
      },
      {
        id: '__ci_band',
        name: '__ci_band',
        type: 'line',
        yAxisIndex: 0,
        data: ciBandData,
        stack: '__ci',
        smooth: true,
        showSymbol: false,
        silent: true,
        lineStyle: { opacity: 0 },
        areaStyle: { color: isDark ? 'rgba(244, 114, 182, 0.16)' : 'rgba(236, 72, 153, 0.13)' },
        z: 1,
      }
    );
  }

  // Main E2 curve
  series.push({
    name: t('chart.totalE2'),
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
      symbolSize: isMobile ? 18 : 32,
      data: eventMarkPoints,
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
        name: t('chart.sublingual'),
        type: 'line',
        yAxisIndex: 0,
        data: slData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#db2777' },
      },
      {
        name: t('chart.oral'),
        type: 'line',
        yAxisIndex: 0,
        data: oralData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#f59e0b' },
      },
      {
        name: t('chart.patch'),
        type: 'line',
        yAxisIndex: 0,
        data: patchData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#06b6d4' },
      },
      {
        name: t('chart.gel'),
        type: 'line',
        yAxisIndex: 0,
        data: gelData,
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 1.5, type: 'dashed', color: '#10b981' },
      },
      {
        name: t('chart.injection'),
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
      name: t('chart.cpa'),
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

  // dC/dt Rate curve (tertiary y-axis)
  if (showDcdt.value) {
    series.push({
      name: t('chart.rate'),
      type: 'line',
      yAxisIndex: 2,
      data: dcdtData,
      smooth: true,
      showSymbol: false,
      lineStyle: {
        width: 2.0,
        color: '#06b6d4', // Cyan
        type: 'solid',
      },
      itemStyle: {
        color: '#06b6d4',
      },
      markLine: {
        silent: true,
        symbol: ['none', 'none'],
        data: [
          {
            name: t('chart.equilibrium'),
            yAxis: 0,
            lineStyle: {
              color: isDark ? 'rgba(6, 182, 212, 0.45)' : 'rgba(6, 182, 212, 0.55)',
              type: 'dashed',
              width: 1.2,
            },
            label: {
              formatter: 'dC/dt = 0',
              position: 'insideEndTop',
              color: '#06b6d4',
              fontSize: isMobile ? 9 : 10,
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
              padding: [2, 4],
              borderRadius: 3,
            },
          },
        ],
      },
    });
  }

  // 実測の採血値 (pg/mL)
  const labData = props.labs
    .filter((l) => l.timeH >= startH && l.timeH <= endH)
    .map((l) => [Math.round(l.timeH * 3600 * 1000), Math.round(convertToPgMl(l.concValue, l.unit) * 10) / 10]);
  if (labData.length > 0) {
    series.push({
      name: t('lab.measuredE2'),
      type: 'scatter',
      yAxisIndex: 0,
      data: labData,
      symbol: 'diamond',
      symbolSize: isMobile ? 11 : 14,
      z: 10,
      itemStyle: { color: '#e11d48', borderColor: isDark ? '#0f172a' : '#fff', borderWidth: 1.5 },
    });
  }

  const option: echarts.EChartsOption = {
    animation: false,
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
          badgeHtml = `<span class="px-1.5 py-0.5 bg-rose-500 text-white rounded text-[10px] font-bold">${t('chart.now')}</span>`;
        } else if (isFuture) {
          const futureTag = diffHours < 24 ? `+${diffHours.toFixed(1)}h` : `+${(diffHours / 24).toFixed(1)}d`;
          badgeHtml = `<span class="px-1.5 py-0.5 bg-indigo-500 text-white rounded text-[10px] font-bold">${t('chart.future', { tag: futureTag })}</span>`;
        }

        const pt = ptsMap.get(timestamp);
        const dcdtVal = pt ? pt.e2Dcdt : sim.dCdtAt(timestamp / (3600 * 1000));
        const dcdtSign = dcdtVal > 0 ? '+' : '';
        const dcdtTrend = dcdtVal > 0.1
          ? `<span style="color:#10b981;font-weight:bold;">${t('chart.rising')}</span>`
          : dcdtVal < -0.1
          ? `<span style="color:#f59e0b;font-weight:bold;">${t('chart.falling')}</span>`
          : `<span style="color:#64748b;font-weight:bold;">${t('chart.balanced')}</span>`;

        let html = `
          <div class="flex items-center justify-between gap-3 text-xs mb-1.5 border-b border-slate-200/60 dark:border-slate-700/60 pb-1">
            <span class="font-medium text-slate-500">${dateStr}</span>
            ${badgeHtml}
          </div>
        `;
        for (const item of params) {
          if (String(item.seriesName).startsWith('__ci')) continue;
          const val = item.value[1];
          const unit = item.seriesName.includes('CPA')
            ? 'ng/mL'
            : item.seriesName.includes('dC/dt')
            ? 'pg/mL·h'
            : 'pg/mL';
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

        if (pt && Number.isFinite(pt.e2Ci95Low)) {
          html += `
            <div class="flex items-center justify-between gap-4 text-[11px] py-0.5 text-slate-500 dark:text-slate-400">
              <span>${t('lab.confidence')}</span>
              <span class="font-bold font-mono">${pt.e2Ci95Low.toFixed(0)}–${pt.e2Ci95High.toFixed(0)} pg/mL</span>
            </div>
          `;
        }
        html += `
          <div class="flex items-center justify-between gap-4 text-[11px] pt-1 mt-1 border-t border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400">
            <span class="flex items-center gap-1">
              <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#06b6d4;"></span>
              <span>${t('chart.rateLabel')}</span>
            </span>
            <span class="font-bold font-mono">${dcdtSign}${dcdtVal.toFixed(1)} pg/mL·h ${dcdtTrend}</span>
          </div>
        `;

        return html;
      },
    },
    legend: {
      data: series.map((x: any) => x.name).filter((n: string) => !n.startsWith('__')),
      type: isMobile ? 'scroll' : 'plain',
      top: 0,
      left: isMobile ? 'center' : undefined,
      right: isMobile ? undefined : 16,
      textStyle: {
        color: isDark ? '#cbd5e1' : '#475569',
        fontSize: isMobile ? 10 : 12,
      },
      icon: 'roundRect',
    },
    grid: {
      left: isMobile ? 8 : '4%',
      right: (showCpa.value && showDcdt.value)
        ? (isMobile ? 48 : '7%')
        : (showCpa.value || showDcdt.value)
        ? (isMobile ? 28 : '5%')
        : (isMobile ? 8 : '4%'),
      // 右軸が2本 (CPA + dC/dt) のときは軸名を2段に積むため上余白を広げる
      top: showCpa.value && showDcdt.value ? 74 : 48,
      bottom: isMobile ? 32 : 60,
      containLabel: true,
    },
    xAxis: {
      type: 'time',
      boundaryGap: ['0%', '0%'],
      axisLine: { lineStyle: { color: isDark ? '#334155' : '#cbd5e1' } },
      axisLabel: {
        color: isDark ? '#94a3b8' : '#64748b',
        fontSize: isMobile ? 10 : 11,
        hideOverlap: true, // 狭い画面で日時ラベルが重ならないよう間引く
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
        name: isMobile ? 'E2 (pg/mL)' : t('chart.e2Axis'),
        nameTextStyle: {
          color: '#ec4899',
          align: 'left',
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
        name: isMobile ? 'CPA (ng/mL)' : t('chart.cpaAxis'),
        nameTextStyle: {
          color: '#6366f1',
          align: 'right',
          fontSize: isMobile ? 10 : 12,
          fontWeight: 'bold',
        },
        position: 'right',
        show: showCpa.value,
        axisLine: { show: true, lineStyle: { color: '#6366f1' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 10 : 11 },
        splitLine: { show: false },
      },
      {
        type: 'value',
        name: isMobile ? 'dC/dt' : t('chart.rateAxis'),
        nameTextStyle: {
          color: '#06b6d4',
          align: 'right',
          fontSize: isMobile ? 10 : 12,
          fontWeight: 'bold',
        },
        position: 'right',
        offset: showCpa.value ? (isMobile ? 36 : 58) : 0,
        nameGap: showCpa.value ? 36 : 15,
        show: showDcdt.value,
        axisLine: { show: true, lineStyle: { color: '#06b6d4' } },
        axisLabel: {
          color: isDark ? '#94a3b8' : '#64748b',
          fontSize: isMobile ? 9 : 11,
          // 目盛り値は 0.2 / 5 / 50 のような「きりの良い値」なので、浮動小数点誤差だけ落として
          // 必要な桁数をそのまま表示する (toFixed(0) だと小さい範囲で +1,+1,+0… と重複していた)
          formatter: (v: number) => {
            const s = String(Number(v.toFixed(6)));
            return v > 0 ? `+${s}` : s;
          },
        },
        splitLine: { show: false },
      },
    ],
    dataZoom: [
      {
        type: 'slider',
        show: true,
        bottom: isMobile ? 0 : 8,
        height: isMobile ? 18 : 20,
        borderColor: 'transparent',
        backgroundColor: isDark ? '#1e293b' : '#f1f5f9',
        fillerColor: isDark ? 'rgba(236, 72, 153, 0.25)' : 'rgba(236, 72, 153, 0.2)',
        handleStyle: { color: '#ec4899' },
        textStyle: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 9 : 11 },
      },
      {
        type: 'inside',
        zoomOnMouseWheel: !isMobile,
        moveOnMouseMove: !isMobile,
        moveOnMouseWheel: false,
      },
    ],
    series,
  };

  chartInstance.setOption(option, true);
}

function handleResize() {
  const currentIsMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  if (currentIsMobile !== lastIsMobile) {
    updateChartOptions();
  }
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
    props.labs,
    props.calibration,
    locale.value,
    timeWindow.value,
    futureHours.value,
    showBreakdown.value,
    showCpa.value,
    showDcdt.value,
    showNowLine.value,
    showTargetRange.value,
    targetRangeMode.value,
    customMin.value,
    customMax.value,
    showEventMarkers.value,
    showCi.value,
    props.darkMode
  ],
  () => {
    nextTick(() => {
      updateChartOptions();
    });
  }
);

watch(
  () => isSettingsOpen.value,
  (open) => {
    if (typeof document !== 'undefined') {
      if (open) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = '';
      }
    }
  }
);

onMounted(() => {
  nextTick(() => {
    initChart();
    window.addEventListener('resize', handleResize);
    if (typeof ResizeObserver !== 'undefined' && chartContainer.value) {
      resizeObserver = new ResizeObserver(() => handleResize());
      resizeObserver.observe(chartContainer.value);
    }
    // Refresh current time every minute
    timer = setInterval(() => {
      nowTimestamp.value = Date.now();
    }, 60000);
  });
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
  window.removeEventListener('resize', handleResize);
  resizeObserver?.disconnect();
  if (typeof document !== 'undefined') {
    document.body.style.overflow = '';
  }
  chartInstance?.dispose();
});
</script>

<template>
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-5 flex flex-col gap-3.5 sm:gap-4">
    <!-- Toolbar: 表示範囲 + グラフ設定 + 書き出し だけを常時表示 -->
    <div class="flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <div class="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex-1 sm:flex-none min-w-0" role="radiogroup" :aria-label="t('chart.view')">
          <span class="hidden sm:flex text-xs font-semibold px-2 text-slate-500 dark:text-slate-400 items-center gap-1 shrink-0">
            <Calendar class="w-3.5 h-3.5" /> {{ t('chart.view') }}
          </span>
          <button
            v-for="opt in (['1d', '7d', '15d', '30d', 'all'] as const)"
            :key="opt"
            role="radio"
            :aria-checked="timeWindow === opt"
            @click="timeWindow = opt"
            class="flex-1 sm:flex-none sm:px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all text-center whitespace-nowrap"
            :class="timeWindow === opt
              ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
          >
            {{ opt === 'all' ? t('chart.all') : opt.toUpperCase() }}
          </button>
        </div>
        <button
          @click="isSettingsOpen = true"
          class="sm:ml-auto flex items-center gap-1.5 h-9 px-2.5 sm:px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          :title="t('nav.chart')"
          :aria-label="t('nav.chart')"
        >
          <SlidersHorizontal class="w-4 h-4" />
          <span class="hidden sm:inline">{{ t('nav.chart') }}</span>
        </button>
        <button
          @click="exportImage"
          class="flex items-center justify-center h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          :title="t('chart.exportPng')"
          :aria-label="t('chart.exportPng')"
        >
          <Download class="w-4 h-4" />
        </button>
      </div>

      <!-- 現在有効な設定の要約 (タップで設定シートを開く) -->
      <button
        @click="isSettingsOpen = true"
        class="flex flex-wrap items-center gap-1.5 text-[11px] text-left"
        :aria-label="t('nav.chart')"
      >
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
          <Clock class="w-3 h-3" /> {{ t('chart.forecast') }} {{ futureLabel(futureHours) }}
        </span>
        <span v-if="showTargetRange" class="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
          {{ t('chart.target', { min: activeTargetRange.min, max: activeTargetRange.max }) }}
        </span>
        <span
          v-for="tg in DISPLAY_TOGGLES.filter((x) => x.r.value)"
          :key="tg.key"
          class="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >{{ t(tg.label) }}</span>
      </button>
    </div>

    <!-- Chart Canvas Container & Empty State Guide -->
    <div class="relative w-full h-[320px] sm:h-[460px]">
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
          {{ t('chart.empty') }}
        </h4>
        <p class="text-xs text-slate-500 dark:text-slate-400 max-w-sm mb-4 leading-relaxed">
          {{ t('chart.emptyHint') }}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2">
          <button
            @click="emit('openAdd')"
            class="px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all flex items-center gap-1.5"
          >
            <Plus class="w-3.5 h-3.5" /> {{ t('chart.firstDose') }}
          </button>
          <button
            @click="emit('openImport')"
            class="px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-all flex items-center gap-1.5"
          >
            <Upload class="w-3.5 h-3.5" /> {{ t('chart.importEvents') }}
          </button>
          <button
            @click="emit('loadExample')"
            class="px-3 py-1.5 text-xs font-medium rounded-xl text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 transition-all flex items-center gap-1"
          >
            <Sparkles class="w-3.5 h-3.5" /> {{ t('chart.demo') }}
          </button>
        </div>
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
          <span class="font-bold text-slate-900 dark:text-slate-100 mr-1">{{ t('chart.trend') }}</span>
          <template v-if="futurePlanning.peakFound">
            <span>
              <span v-html="peakSentenceHtml"></span>
            </span>
          </template>
          <template v-if="futurePlanning.isCurrentlyBelow">
            <span class="text-amber-600 dark:text-amber-400 font-semibold">
              {{ t('chart.belowTarget', { cur: currentNowConcentration.e2.toFixed(1), min: futurePlanning.targetMin }) }}
            </span>
          </template>
          <template v-else-if="futurePlanning.dropBelowH !== null">
            <span>
              <span v-html="dropSentenceHtml"></span>
            </span>
          </template>
          <template v-else>
            <span class="text-emerald-700 dark:text-emerald-300 font-medium">
              {{ t('chart.stable', { h: futurePlanning.futureHours, min: futurePlanning.targetMin }) }}
            </span>
          </template>
        </div>
      </div>

      <div class="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-pink-100/60 dark:border-pink-900/30 flex-wrap">
        <span v-if="futurePlanning.peakFound" class="mr-1">
          {{ t('chart.peak') }} <strong class="text-emerald-600 dark:text-emerald-400 font-bold">{{ futurePlanning.peakFutureE2.toFixed(0) }} pg/mL</strong>
        </span>
        <span>{{ t('chart.trough') }}</span>
        <span class="font-bold text-slate-800 dark:text-slate-200">{{ futurePlanning.minFutureE2.toFixed(1) }} pg/mL</span>
        <span class="text-[10px] text-slate-400">({{ futurePlanning.minFutureFormatted }})</span>
      </div>
    </div>

    <!-- Active Window Stats Bar -->
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3 bg-slate-50/80 dark:bg-slate-800/40 p-2.5 sm:p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs">
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">{{ t('chart.e2Average') }}</div>
        <div class="text-sm sm:text-base font-bold text-pink-600 dark:text-pink-400 mt-0.5">
          {{ windowStats.e2Avg.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">pg/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">{{ t('chart.e2Extremes') }}</div>
        <div class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5">
          {{ windowStats.e2Max.toFixed(0) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.e2Min.toFixed(0) }} <span class="text-[11px] font-normal text-slate-500">pg/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">{{ t('chart.cpaAverage') }}</div>
        <div class="text-sm sm:text-base font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
          {{ windowStats.cpaAvg.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">ng/mL</span>
        </div>
      </div>
      <div>
        <div class="text-slate-400 dark:text-slate-500 font-medium">{{ t('chart.cpaExtremes') }}</div>
        <div class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5">
          {{ windowStats.cpaMax.toFixed(1) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.cpaMin.toFixed(1) }} <span class="text-[11px] font-normal text-slate-500">ng/mL</span>
        </div>
      </div>
      <div class="col-span-2 sm:col-span-1">
        <div class="text-slate-400 dark:text-slate-500 font-medium">{{ t('chart.rateExtremes') }}</div>
        <div class="text-sm sm:text-base font-bold text-cyan-600 dark:text-cyan-400 mt-0.5 truncate">
          {{ windowStats.dcdtMax > 0 ? '+' : '' }}{{ windowStats.dcdtMax.toFixed(1) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.dcdtMin.toFixed(1) }} <span class="text-[10px] font-normal text-slate-500">/h</span>
        </div>
      </div>
    </div>

  </div>

  <!-- Target Range Customization Modal / Bottom Sheet (Teleported to body to avoid overflow clipping on mobile) -->
  <Teleport to="body">
    <div
      v-if="isSettingsOpen"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      @click.self="isSettingsOpen = false"
    >
      <div
        class="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4 max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        <!-- Modal Header -->
        <div class="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold">
              <SlidersHorizontal class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">{{ t('nav.chart') }}</h3>
            </div>
          </div>
          <button
            @click="isSettingsOpen = false"
            class="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Modal Body (Scrollable) -->
        <div class="space-y-5 overflow-y-auto pr-1 overscroll-contain">
          <!-- 予測期間 -->
          <div class="space-y-2">
            <div class="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Clock class="w-3.5 h-3.5 text-indigo-500" /> {{ t('nav.forecast') }}
            </div>
            <div class="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl" role="radiogroup">
              <button
                v-for="h in FUTURE_OPTIONS"
                :key="h"
                role="radio"
                :aria-checked="futureHours === h"
                @click="futureHours = h"
                class="py-1.5 text-xs font-medium rounded-lg transition-all"
                :class="futureHours === h
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
              >{{ futureLabel(h) }}</button>
            </div>
          </div>

          <!-- 表示項目 -->
          <div class="space-y-2">
            <div class="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Layers class="w-3.5 h-3.5 text-pink-500" /> {{ t('nav.display') }}
            </div>
            <div class="rounded-xl border border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              <label
                v-for="tg in DISPLAY_TOGGLES"
                :key="tg.key"
                class="flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer"
              >
                <span class="text-xs font-medium text-slate-700 dark:text-slate-200">{{ t(tg.label) }}</span>
                <span class="relative inline-flex items-center">
                  <input type="checkbox" :checked="tg.r.value" @change="tg.r.value = !tg.r.value" class="sr-only peer" />
                  <span class="w-9 h-5 bg-slate-200 rounded-full dark:bg-slate-700 peer-checked:bg-pink-600 transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-pink-400"></span>
                </span>
              </label>
            </div>
          </div>

          <!-- 目標範囲 -->
          <div class="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 -mb-3">
            <SlidersHorizontal class="w-3.5 h-3.5 text-emerald-500" /> {{ t('nav.target') }}
          </div>
          <!-- Toggle switch -->
          <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
            <div>
              <div class="text-xs font-semibold text-slate-800 dark:text-slate-200">{{ t('chart.enableTarget') }}</div>
              <div class="text-[11px] text-slate-500">{{ t('chart.bandHint') }}</div>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" v-model="showTargetRange" class="sr-only peer" />
              <div class="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
            </label>
          </div>

          <!-- Presets -->
          <div class="space-y-2">
            <label class="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{{ t('chart.presets') }}</label>
            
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
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('chart.standardHint') }}</div>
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
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('chart.conservativeHint') }}</div>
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
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('chart.monoHint') }}</div>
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
                  <div class="text-xs font-bold">{{ t('chart.custom') }}</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('chart.customHint') }}</div>
                </div>
              </div>
            </label>
          </div>

          <!-- Custom Inputs -->
          <div v-if="targetRangeMode === 'custom'" class="space-y-1.5">
            <div class="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 flex items-center gap-3">
              <div class="flex-1">
                <span class="text-[11px] font-semibold text-slate-500 block mb-1">{{ t('chart.min') }}</span>
                <div class="relative">
                  <input
                    type="number"
                    min="0"
                    v-model.number="customMin"
                    class="w-full pl-2.5 pr-12 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                  />
                  <span class="absolute right-2 top-2 text-[10px] text-slate-400">pg/mL</span>
                </div>
              </div>
              <span class="text-slate-400 pt-5">~</span>
              <div class="flex-1">
                <span class="text-[11px] font-semibold text-slate-500 block mb-1">{{ t('chart.max') }}</span>
                <div class="relative">
                  <input
                    type="number"
                    min="0"
                    v-model.number="customMax"
                    class="w-full pl-2.5 pr-12 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                  />
                  <span class="absolute right-2 top-2 text-[10px] text-slate-400">pg/mL</span>
                </div>
              </div>
            </div>
            <p v-if="(Number(customMin) || 0) >= (Number(customMax) || 0)" class="text-[11px] text-amber-600 dark:text-amber-400">
              {{ t('chart.orderHint') }}
            </p>
          </div>
        </div>

        <!-- Confirm Button -->
        <div class="pt-2 border-t border-slate-100 dark:border-slate-800 shrink-0">
          <button
            @click="isSettingsOpen = false"
            class="w-full py-2.5 bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white font-semibold text-xs sm:text-sm rounded-xl shadow transition-all flex items-center justify-center gap-1.5"
          >
            <Check class="w-4 h-4" /> {{ t('nav.done') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
