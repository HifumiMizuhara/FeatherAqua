<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick, type Ref } from 'vue';
import * as echarts from 'echarts/core';
import { LineChart, ScatterChart } from 'echarts/charts';
import {
  TooltipComponent,
  GridComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkPointComponent,
  MarkAreaComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { t, locale } from '../i18n';
import { normalizeRoute } from '../pk/pk_model';
import { windowStats as calculateWindowStats } from '../pk/windowStats';
import type { PkSimulator } from '../pk/pk_model';
import { convertToPgMl } from '../pk/calibration';
import { useNow } from '../composables/useNow';
import { useE2Unit } from '../composables/useUnit';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { DoseEvent, LabResult, SimPoint, TimeWindowOption } from '../types';
import { formatTimeH, ROUTE_LABELS } from '../utils/formatters';
import {
  Calendar,
  Layers,
  Sparkles,
  Download,
  SlidersHorizontal,
  Clock,
  Plus,
  Upload,
  Pill,
  X,
  Check,
  RotateCcw,
} from 'lucide-vue-next';

echarts.use([
  LineChart,
  ScatterChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkPointComponent,
  MarkAreaComponent,
  CanvasRenderer,
]);

const PREFS_KEY = 'featheraqua_chart_prefs_v1';

interface ChartPrefs {
  timeWindow: Exclude<TimeWindowOption, 'custom'>;
  futureHours: number;
  showBreakdown: boolean;
  showCpa: boolean;
  showDcdt: boolean;
  showNowLine: boolean;
  showEventMarkers: boolean;
  showCi: boolean;
  showUncalibrated: boolean;
  showScheduled: boolean;
  showTargetRange: boolean;
  targetRangeMode: '100-200' | '50-150' | '200-300' | 'custom';
  customMin: number;
  customMax: number;
}

const DEFAULT_PREFS: ChartPrefs = {
  timeWindow: '7d',
  futureHours: 48,
  showBreakdown: false,
  showCpa: true,
  showDcdt: false,
  showNowLine: true,
  showEventMarkers: true,
  showCi: true,
  showUncalibrated: false,
  showScheduled: true,
  showTargetRange: true,
  targetRangeMode: '100-200',
  customMin: 80,
  customMax: 220,
};

function loadPrefs(): ChartPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw);
    const validWindows = ['1d', '7d', '15d', '30d', 'all'];
    const validFuture = [24, 48, 72, 168, 336];
    const validTarget = ['100-200', '50-150', '200-300', 'custom'];
    return {
      timeWindow: validWindows.includes(p.timeWindow) ? p.timeWindow : DEFAULT_PREFS.timeWindow,
      futureHours: validFuture.includes(Number(p.futureHours)) ? Number(p.futureHours) : DEFAULT_PREFS.futureHours,
      showBreakdown: typeof p.showBreakdown === 'boolean' ? p.showBreakdown : DEFAULT_PREFS.showBreakdown,
      showCpa: typeof p.showCpa === 'boolean' ? p.showCpa : DEFAULT_PREFS.showCpa,
      showDcdt: typeof p.showDcdt === 'boolean' ? p.showDcdt : DEFAULT_PREFS.showDcdt,
      showNowLine: typeof p.showNowLine === 'boolean' ? p.showNowLine : DEFAULT_PREFS.showNowLine,
      showEventMarkers: typeof p.showEventMarkers === 'boolean' ? p.showEventMarkers : DEFAULT_PREFS.showEventMarkers,
      showCi: typeof p.showCi === 'boolean' ? p.showCi : DEFAULT_PREFS.showCi,
      showUncalibrated: typeof p.showUncalibrated === 'boolean' ? p.showUncalibrated : DEFAULT_PREFS.showUncalibrated,
      showScheduled: typeof p.showScheduled === 'boolean' ? p.showScheduled : DEFAULT_PREFS.showScheduled,
      showTargetRange: typeof p.showTargetRange === 'boolean' ? p.showTargetRange : DEFAULT_PREFS.showTargetRange,
      targetRangeMode: validTarget.includes(p.targetRangeMode) ? p.targetRangeMode : DEFAULT_PREFS.targetRangeMode,
      customMin: Number.isFinite(Number(p.customMin)) ? Math.max(0, Number(p.customMin)) : DEFAULT_PREFS.customMin,
      customMax: Number.isFinite(Number(p.customMax)) ? Math.max(0, Number(p.customMax)) : DEFAULT_PREFS.customMax,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

const props = defineProps<{
  simulator: PkSimulator;
  whatIfSimulator?: PkSimulator | null;
  scheduleSimulator?: PkSimulator | null;
  labs: LabResult[];
  darkMode?: boolean;
}>();

const emit = defineEmits<{
  (e: 'openAdd'): void;
  (e: 'openImport'): void;
  (e: 'editEvent', ev: DoseEvent): void;
  (e: 'targetChange', range: { min: number; max: number; forecastHours: number; chartHours: number }): void;
}>();

const chartContainer = ref<HTMLDivElement | null>(null);
const settingsDialog = ref<HTMLDialogElement | null>(null);
let chartInstance: echarts.ECharts | null = null;
let resizeObserver: ResizeObserver | null = null;
let teardownLightDismiss: (() => void) | null = null;

// Persisted controls
const init = loadPrefs();
const timeWindow = ref<Exclude<TimeWindowOption, 'custom'>>(init.timeWindow);
const futureHours = ref<number>(init.futureHours);
const showBreakdown = ref<boolean>(init.showBreakdown);
const showCpa = ref<boolean>(init.showCpa);
const showDcdt = ref<boolean>(init.showDcdt);
const showNowLine = ref<boolean>(init.showNowLine);
const showEventMarkers = ref<boolean>(init.showEventMarkers);
const showCi = ref<boolean>(init.showCi);
const showUncalibrated = ref<boolean>(init.showUncalibrated);
const showScheduled = ref<boolean>(init.showScheduled);
const showTargetRange = ref<boolean>(init.showTargetRange);
const targetRangeMode = ref<'100-200' | '50-150' | '200-300' | 'custom'>(init.targetRangeMode);
const customMin = ref<number>(init.customMin);
const customMax = ref<number>(init.customMax);

function savePrefs() {
  try {
    const payload: ChartPrefs = {
      timeWindow: timeWindow.value,
      futureHours: futureHours.value,
      showBreakdown: showBreakdown.value,
      showCpa: showCpa.value,
      showDcdt: showDcdt.value,
      showNowLine: showNowLine.value,
      showEventMarkers: showEventMarkers.value,
      showCi: showCi.value,
      showUncalibrated: showUncalibrated.value,
      showScheduled: showScheduled.value,
      showTargetRange: showTargetRange.value,
      targetRangeMode: targetRangeMode.value,
      customMin: customMin.value,
      customMax: customMax.value,
    };
    localStorage.setItem(PREFS_KEY, JSON.stringify(payload));
  } catch {
    /* session only */
  }
}

watch(
  [
    timeWindow,
    futureHours,
    showBreakdown,
    showCpa,
    showDcdt,
    showNowLine,
    showEventMarkers,
    showCi,
    showUncalibrated,
    showScheduled,
    showTargetRange,
    targetRangeMode,
    customMin,
    customMax,
  ],
  savePrefs
);

// Track zoom state so periodic clock refreshes never wipe the user's pan/zoom
const zoomStart = ref<number>(0);
const zoomEnd = ref<number>(100);
const isZoomed = computed(() => zoomStart.value > 0.2 || zoomEnd.value < 99.8);

function resetZoom() {
  zoomStart.value = 0;
  zoomEnd.value = 100;
  chartInstance?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
}

watch(timeWindow, () => {
  zoomStart.value = 0;
  zoomEnd.value = 100;
});

const hasCpaEvents = computed(() => props.simulator.events.some((e) => e.ester === 'CPA'));
const effectiveShowCpa = computed(() => showCpa.value && hasCpaEvents.value);

const FUTURE_OPTIONS = [24, 48, 72, 168, 336] as const;
const futureLabel = (h: number) => t('chart.futureDays', { days: h / 24 });
const DISPLAY_TOGGLES = [
  { key: 'scheduled', r: showScheduled, label: 'chart.scheduled' },
  { key: 'now', r: showNowLine, label: 'chart.nowLine' },
  { key: 'cpa', r: showCpa, label: 'chart.cpaLine' },
  { key: 'breakdown', r: showBreakdown, label: 'chart.breakdown' },
  { key: 'dcdt', r: showDcdt, label: 'chart.rateLine' },
  { key: 'markers', r: showEventMarkers, label: 'chart.markers' },
  { key: 'ci', r: showCi, label: 'lab.confidenceLabel' },
  { key: 'uncal', r: showUncalibrated, label: 'chart.uncalibratedLine' },
] as const;

const activeTargetRange = computed(() => {
  if (targetRangeMode.value === '100-200') {
    return { min: 100, max: 200 };
  } else if (targetRangeMode.value === '50-150') {
    return { min: 50, max: 150 };
  } else if (targetRangeMode.value === '200-300') {
    return { min: 200, max: 300 };
  } else {
    const rawMin = Math.max(0, Number(customMin.value) || 0);
    const rawMax = Math.max(0, Number(customMax.value) || 300);
    const min = Math.min(rawMin, rawMax);
    const max = Math.max(rawMin, rawMax);
    return { min, max };
  }
});

// Shared clock & display unit
const nowTimestamp = useNow();
const { e2Unit, unitLabel, scaleFactor, fromPgMl, toPgMl } = useE2Unit();
const uVal = (pgMl: number) => Math.round(fromPgMl(pgMl) * 10) / 10;
const uFmt = (pgMl: number, d?: number) => fromPgMl(pgMl).toFixed(d ?? (e2Unit.value === 'pmol/l' ? 0 : 1));

const rangeText = (min: number, max: number) => `${uFmt(min, 0)} ~ ${uFmt(max, 0)} ${unitLabel.value}`;

// The custom range is stored in pg/mL and edited in the display unit.
const inDisplayUnit = (pg: Ref<number>) => computed<number | ''>({
  get: () => (pg.value === ('' as unknown) ? '' : Math.round(fromPgMl(pg.value) * 100) / 100),
  set: (v) => { pg.value = (v === '' ? '' : toPgMl(v)) as number; },
});
const customMinInput = inDisplayUnit(customMin);
const customMaxInput = inDisplayUnit(customMax);

function getDataUrl(): string | null {
  if (!chartInstance) return null;
  return chartInstance.getDataURL({
    type: 'png',
    pixelRatio: 2,
    backgroundColor: props.darkMode ? '#0f172a' : '#ffffff',
  });
}

defineExpose({ getDataUrl });

const timeRangeBounds = computed(() => {
  const evs = props.simulator.events;
  const nowH = nowTimestamp.value / 3600000;
  const fH = Number(futureHours.value) || 48;

  if (!evs || evs.length === 0) {
    return { startH: nowH - 168, endH: nowH + fH, stepH: 15 / 60 };
  }

  const minEventH = evs[0].timeH;
  const maxEventH = evs[evs.length - 1].timeH;
  const isNowRelevant = Math.abs(nowH - maxEventH) < 24 * 120;
  const anchorH = isNowRelevant ? nowH : maxEventH;

  if (timeWindow.value === '1d') {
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
    const startH = Math.min(minEventH - 6, anchorH - 24);
    const endH = Math.max(maxEventH, anchorH) + fH;
    const spanH = endH - startH;
    const stepH = spanH > 24 * 90 ? 2.0 : spanH > 24 * 30 ? 1.0 : 0.25;
    return { startH, endH, stepH: Math.max(stepH, spanH / 24000) };
  }
});

const chartHours = computed(() => Math.ceil(timeRangeBounds.value.endH - nowTimestamp.value / 3600000));
watch(
  [activeTargetRange, futureHours, chartHours],
  ([range, fh, ch]) => {
    emit('targetChange', { min: range.min, max: range.max, forecastHours: fh, chartHours: ch });
  },
  { immediate: true }
);

const activeSchedule = computed(() => (showScheduled.value ? props.scheduleSimulator ?? null : null));

const futureTrajectory = computed(() => {
  const sim = activeSchedule.value ?? props.simulator;
  const nowH = nowTimestamp.value / 3600000;
  const currentE2 = sim.concentrationAt(nowH);
  const fH = Number(futureHours.value) || 48;

  let minFutureE2 = currentE2;
  let minFutureH = nowH;
  let peakFutureE2 = currentE2;
  let peakFutureH = nowH;
  let peakFound = false;

  const sampleCount = Math.min(Math.max(Math.round(fH * 6), 120), 600);
  const dt = fH / sampleCount;
  let prevC = currentE2;
  const samples = new Array<{ t: number; c: number }>(sampleCount);

  for (let i = 1; i <= sampleCount; i++) {
    const tVal = nowH + i * dt;
    const c = sim.concentrationAt(tVal);
    samples[i - 1] = { t: tVal, c };
    if (c < minFutureE2) {
      minFutureE2 = c;
      minFutureH = tVal;
    }
    if (!peakFound && c < prevC && prevC > currentE2 + 0.5) {
      peakFutureE2 = prevC;
      peakFutureH = nowH + (i - 1) * dt;
      peakFound = true;
    }
    prevC = c;
  }

  return { nowH, currentE2, fH, samples, minFutureE2, minFutureH, peakFound, peakFutureE2, peakFutureH };
});

const futurePlanning = computed(() => {
  const { nowH, currentE2, fH, samples, minFutureE2, minFutureH, peakFound, peakFutureE2, peakFutureH } = futureTrajectory.value;
  const targetMin = activeTargetRange.value.min;

  let dropBelowH: number | null = null;
  if (currentE2 >= targetMin) {
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].c < targetMin) {
        dropBelowH = samples[i].t;
        break;
      }
    }
  }

  const formatOffset = (targetH: number) => {
    const diffHours = targetH - nowH;
    return diffHours < 24
      ? t('chart.hoursLater', { n: diffHours.toFixed(1) })
      : t('chart.daysLater', { d: (diffHours / 24).toFixed(1), h: diffHours.toFixed(0) });
  };

  return {
    currentE2,
    targetMin,
    futureHours: fH,
    dropBelowH,
    dropTimeDiffStr: dropBelowH !== null ? formatOffset(dropBelowH) : '',
    dropTimeFormatted: dropBelowH !== null ? formatTimeH(dropBelowH, 'MM-dd HH:mm') : '',
    minFutureE2,
    minFutureFormatted: formatTimeH(minFutureH, 'MM-dd HH:mm'),
    peakFound,
    peakFutureE2,
    peakTimeDiffStr: peakFound ? formatOffset(peakFutureH) : '',
    peakTimeFormatted: peakFound ? formatTimeH(peakFutureH, 'MM-dd HH:mm') : '',
    isCurrentlyBelow: currentE2 < targetMin,
  };
});

const simulationPoints = computed<SimPoint[]>(() => {
  const { startH, endH, stepH } = timeRangeBounds.value;
  return props.simulator.simulateGrid(startH, endH, stepH);
});

const simulationPointsMap = computed<Map<number, SimPoint>>(() => {
  const m = new Map<number, SimPoint>();
  const pts = simulationPoints.value;
  for (let i = 0; i < pts.length; i++) {
    m.set(pts[i].timestampMs, pts[i]);
  }
  return m;
});

const peakSentenceHtml = computed(() => {
  const fp = futurePlanning.value;
  const em = (v: string | number) => `<strong class="text-emerald-600 dark:text-emerald-400 font-bold">${v}</strong>`;
  return t('chart.peakPrediction', {
    time: em(fp.peakTimeFormatted),
    diff: fp.peakTimeDiffStr,
    peak: `<strong>${uFmt(fp.peakFutureE2, 0)}</strong>`,
    unit: unitLabel.value,
  });
});

const dropSentenceHtml = computed(() => {
  const fp = futurePlanning.value;
  const pk = (v: string | number) => `<strong class="text-pink-600 dark:text-pink-400 font-bold">${v}</strong>`;
  return t('chart.troughPrediction', {
    time: pk(fp.dropTimeFormatted),
    diff: pk(fp.dropTimeDiffStr),
    min: uFmt(fp.targetMin, 0),
    unit: unitLabel.value,
  });
});

const windowStats = computed(() =>
  calculateWindowStats(props.simulator, props.labs.filter((l) => !l.excluded), timeRangeBounds.value.startH, nowTimestamp.value / 3600000)
);

const isArchivedView = computed(() => {
  const evs = props.simulator.events;
  if (!evs.length) return false;
  return nowTimestamp.value / 3600000 - evs[evs.length - 1].timeH >= 24 * 120;
});

let lastIsMobile = typeof window !== 'undefined' && window.innerWidth < 640;

function openSettings() {
  const el = settingsDialog.value;
  if (!el) return;
  if (!el.open) el.showModal();
  if (!teardownLightDismiss) {
    teardownLightDismiss = useLightDismissFallback(el);
  }
}

function closeSettings() {
  settingsDialog.value?.close();
}

function initChart() {
  if (!chartContainer.value) return;
  if (chartInstance) {
    chartInstance.dispose();
  }
  lastIsMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  chartInstance = echarts.init(chartContainer.value);
  chartInstance.on('datazoom', (params: any) => {
    const batch = params.batch?.[0] ?? params;
    if (typeof batch.start === 'number' && typeof batch.end === 'number') {
      zoomStart.value = batch.start;
      zoomEnd.value = batch.end;
    }
  });
  chartInstance.on('click', (params: any) => {
    if (params.componentType === 'markPoint' && params.data?.eventId) {
      const ev = props.simulator.events.find((e) => e.id === params.data.eventId);
      if (ev) emit('editEvent', ev);
    }
  });
  updateChartOptions();
}

function updateChartOptions() {
  if (!chartInstance) return;

  const isDark = props.darkMode;
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  lastIsMobile = isMobile;
  const pts = simulationPoints.value;
  const ptsMap = simulationPointsMap.value;
  const sim = props.simulator;
  const { startH, endH } = timeRangeBounds.value;
  const nowMs = nowTimestamp.value;
  const calibActive = sim.getCalibration() !== null;
  const showCpaAxis = effectiveShowCpa.value;

  const sf = scaleFactor.value;
  const ul = unitLabel.value;
  const e2Data = pts.map(p => [p.timestampMs, uVal(p.e2Total)]);
  const uncalData = showUncalibrated.value && calibActive
    ? pts.map(p => [p.timestampMs, uVal(sim.rawConcentrationAt(p.timeH))])
    : [];
  const wiSim = props.whatIfSimulator;
  const whatIfData = wiSim
    ? pts.map(p => [p.timestampMs, uVal(wiSim.concentrationAt(p.timeH))])
    : [];
  const schedSim = activeSchedule.value;
  const scheduledData = schedSim
    ? pts.filter(p => p.timestampMs >= nowMs).map(p => [p.timestampMs, uVal(schedSim.concentrationAt(p.timeH))])
    : [];
  const hasCi = showCi.value && calibActive && pts.some(p => Number.isFinite(p.e2Ci95Low));
  const ciLowData = hasCi ? pts.map(p => [p.timestampMs, uVal(p.e2Ci95Low)]) : [];
  const ciBandData = hasCi ? pts.map(p => [p.timestampMs, uVal(p.e2Ci95High - p.e2Ci95Low)]) : [];
  const cpaData = showCpaAxis ? pts.map(p => [p.timestampMs, Math.round(p.cpa * 10) / 10]) : [];
  const dcdtData = showDcdt.value ? pts.map(p => [p.timestampMs, Math.round(p.e2Dcdt * sf * 10) / 10]) : [];

  const slData = showBreakdown.value ? pts.map(p => [p.timestampMs, uVal(p.e2Sublingual)]) : [];
  const oralData = showBreakdown.value ? pts.map(p => [p.timestampMs, uVal(p.e2Oral)]) : [];
  const patchData = showBreakdown.value ? pts.map(p => [p.timestampMs, uVal(p.e2Patch)]) : [];
  const gelData = showBreakdown.value ? pts.map(p => [p.timestampMs, uVal(p.e2Gel)]) : [];
  const injData = showBreakdown.value ? pts.map(p => [p.timestampMs, uVal(p.e2Injection)]) : [];

  // Event markers: auto-compact when crowded so curves stay readable
  const windowEvents = showEventMarkers.value
    ? sim.events.filter(ev => ev.timeH >= startH && ev.timeH <= endH)
    : [];
  const denseMarkers = isMobile || windowEvents.length > 12;

  const eventMarkPoints = windowEvents.map((ev) => {
    const ms = Math.round(ev.timeH * 3600 * 1000);
    const normR = normalizeRoute(ev.route);
    const routeInfo = ROUTE_LABELS[normR] || { label: ev.route, color: '#ec4899' };
    const rate = ev.extras?.releaseRateUGPerDay;
    const labelText = normR === 'patchApply'
      ? (rate ? t('chart.patchDose', { n: rate }) : `${ev.ester} ${ev.doseMG}mg`)
      : normR === 'patchRemove'
      ? t('chart.removePatch')
      : `${ev.ester} ${ev.doseMG}mg`;

    return {
      eventId: ev.id,
      coord: [ms, uVal(sim.concentrationAt(ev.timeH))],
      value: labelText,
      symbol: denseMarkers ? 'circle' : 'pin',
      symbolSize: denseMarkers ? (isMobile ? 7 : 8) : 30,
      label: {
        show: !denseMarkers,
        fontSize: 10,
        color: '#fff',
        formatter: (params: any) => params.value,
      },
      itemStyle: {
        color: routeInfo.color,
        borderColor: isDark ? '#0f172a' : '#fff',
        borderWidth: denseMarkers ? 1.5 : 0,
      },
    };
  });

  const markLineData: any[] = [];
  if (showNowLine.value) {
    markLineData.push({
      name: t('chart.now'),
      xAxis: nowMs,
      lineStyle: { color: '#f43f5e', width: 2, type: 'dashed' },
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

  if (showTargetRange.value) {
    const min = Math.round(fromPgMl(activeTargetRange.value.min));
    const max = Math.round(fromPgMl(activeTargetRange.value.max));
    markLineData.push(
      {
        name: t('chart.lowerLimit', { min, unit: ul }),
        yAxis: min,
        lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
        label: {
          position: isMobile ? 'insideStartTop' : 'insideEndTop',
          formatter: isMobile ? t('chart.lowerShort', { min }) : t('chart.lowerValue', { min, unit: ul }),
          color: '#10b981',
          fontSize: isMobile ? 9 : 11,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
          padding: [2, 5],
          borderRadius: 4,
        },
      },
      {
        name: t('chart.upperLimit', { max, unit: ul }),
        yAxis: max,
        lineStyle: { color: '#10b981', type: 'dashed', width: 1.5 },
        label: {
          position: isMobile ? 'insideStartTop' : 'insideEndTop',
          formatter: isMobile ? t('chart.upperShort', { max }) : t('chart.upperValue', { max, unit: ul }),
          color: '#10b981',
          fontSize: isMobile ? 9 : 11,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
          padding: [2, 5],
          borderRadius: 4,
        },
      }
    );
  }

  const markAreaData = showTargetRange.value
    ? [[
        {
          yAxis: Math.round(fromPgMl(activeTargetRange.value.min)),
          itemStyle: { color: isDark ? 'rgba(16, 185, 129, 0.09)' : 'rgba(16, 185, 129, 0.08)' },
        },
        { yAxis: Math.round(fromPgMl(activeTargetRange.value.max)) },
      ]]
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
        smooth: false,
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
        smooth: false,
        showSymbol: false,
        silent: true,
        lineStyle: { opacity: 0 },
        areaStyle: { color: isDark ? 'rgba(244, 114, 182, 0.16)' : 'rgba(236, 72, 153, 0.13)' },
        z: 1,
      }
    );
  }

  // Uncalibrated reference curve when comparing
  if (uncalData.length > 0) {
    series.push({
      id: 'uncalibrated',
      name: t('chart.uncalibrated'),
      type: 'line',
      yAxisIndex: 0,
      data: uncalData,
      smooth: false,
      showSymbol: false,
      lineStyle: { width: 1.5, type: 'dotted', color: isDark ? '#94a3b8' : '#64748b' },
      itemStyle: { color: isDark ? '#94a3b8' : '#64748b' },
      z: 2,
    });
  }

  // Recorded doses plus the upcoming routine occurrences
  if (scheduledData.length > 0) {
    series.push({
      id: 'scheduled',
      name: t('chart.scheduled'),
      type: 'line',
      yAxisIndex: 0,
      data: scheduledData,
      smooth: false,
      showSymbol: false,
      lineStyle: { width: 2.2, type: 'dashed', color: isDark ? '#fbbf24' : '#d97706' },
      itemStyle: { color: isDark ? '#fbbf24' : '#d97706' },
      z: 5,
    });
  }

  // What-if hypothetical overlay curve
  if (whatIfData.length > 0) {
    series.push({
      id: 'whatif',
      name: t('whatif.seriesName'),
      type: 'line',
      yAxisIndex: 0,
      data: whatIfData,
      smooth: false,
      showSymbol: false,
      lineStyle: { width: 2.2, type: 'dashed', color: '#8b5cf6' },
      itemStyle: { color: '#8b5cf6' },
      z: 5,
    });
  }

  // Main E2 curve (smooth: false avoids overshoot/artifacts at sharp spikes and causal step jumps)
  series.push({
    id: 'e2_total',
    name: t('chart.totalE2'),
    type: 'line',
    yAxisIndex: 0,
    data: e2Data,
    smooth: false,
    showSymbol: false,
    lineStyle: { width: 2.5, color: '#ec4899' },
    itemStyle: { color: '#ec4899' },
    areaStyle: {
      color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: 'rgba(236, 72, 153, 0.25)' },
        { offset: 1, color: 'rgba(236, 72, 153, 0.01)' },
      ]),
    },
    markPoint: {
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
    z: 4,
  });

  if (showBreakdown.value) {
    series.push(
      { id: 'sl', name: t('chart.sublingual'), type: 'line', yAxisIndex: 0, data: slData, smooth: false, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: '#db2777' } },
      { id: 'oral', name: t('chart.oral'), type: 'line', yAxisIndex: 0, data: oralData, smooth: false, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: '#f59e0b' } },
      { id: 'patch', name: t('chart.patch'), type: 'line', yAxisIndex: 0, data: patchData, smooth: false, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: '#06b6d4' } },
      { id: 'gel', name: t('chart.gel'), type: 'line', yAxisIndex: 0, data: gelData, smooth: false, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: '#10b981' } },
      { id: 'inj', name: t('chart.injection'), type: 'line', yAxisIndex: 0, data: injData, smooth: false, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: '#8b5cf6' } },
    );
  }

  if (showCpaAxis) {
    series.push({
      id: 'cpa',
      name: t('chart.cpa'),
      type: 'line',
      yAxisIndex: 1,
      data: cpaData,
      smooth: false,
      showSymbol: false,
      lineStyle: { width: 2.2, color: '#6366f1' },
      itemStyle: { color: '#6366f1' },
      areaStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: 'rgba(99, 102, 241, 0.16)' },
          { offset: 1, color: 'rgba(99, 102, 241, 0.0)' },
        ]),
      },
    });
  }

  if (showDcdt.value) {
    series.push({
      id: 'dcdt',
      name: t('chart.rate'),
      type: 'line',
      yAxisIndex: 2,
      data: dcdtData,
      smooth: false,
      showSymbol: false,
      lineStyle: { width: 1.8, color: '#06b6d4' },
      itemStyle: { color: '#06b6d4' },
      markLine: {
        silent: true,
        symbol: ['none', 'none'],
        data: [{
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
        }],
      },
    });
  }

  const activeLabData = props.labs
    .filter((l) => !l.excluded && l.timeH >= startH && l.timeH <= endH)
    .map((l) => [Math.round(l.timeH * 3600 * 1000), uVal(convertToPgMl(l.concValue, l.unit))]);
  if (activeLabData.length > 0) {
    series.push({
      id: 'labs',
      name: t('lab.measuredE2'),
      type: 'scatter',
      yAxisIndex: 0,
      data: activeLabData,
      symbol: 'diamond',
      symbolSize: isMobile ? 11 : 14,
      z: 10,
      itemStyle: { color: '#e11d48', borderColor: isDark ? '#0f172a' : '#fff', borderWidth: 1.5 },
    });
  }

  const excludedLabData = props.labs
    .filter((l) => l.excluded && l.timeH >= startH && l.timeH <= endH)
    .map((l) => [Math.round(l.timeH * 3600 * 1000), uVal(convertToPgMl(l.concValue, l.unit))]);
  if (excludedLabData.length > 0) {
    series.push({
      id: 'labs_excluded',
      name: t('lab.excludedShort'),
      type: 'scatter',
      yAxisIndex: 0,
      data: excludedLabData,
      symbol: 'diamond',
      symbolSize: isMobile ? 10 : 12,
      z: 9,
      itemStyle: { color: 'transparent', borderColor: isDark ? '#94a3b8' : '#64748b', borderWidth: 1.5 },
    });
  }

  const legendNames = series.map((x: any) => x.name).filter((n: string) => !n.startsWith('__'));
  const legendTopSpace = isMobile ? 34 : (showBreakdown.value || legendNames.length > 5 ? 50 : 32);
  const axisTopSpace = showCpaAxis && showDcdt.value ? 36 : 16;

  const option: echarts.EChartsCoreOption = {
    animation: false,
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      confine: true,
      axisPointer: {
        type: 'cross',
        crossStyle: { color: isDark ? '#64748b' : '#94a3b8' },
      },
      backgroundColor: isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.97)',
      borderColor: isDark ? '#334155' : '#e2e8f0',
      borderWidth: 1,
      textStyle: { color: isDark ? '#f1f5f9' : '#0f172a', fontSize: isMobile ? 11 : 12 },
      formatter: (params: any) => {
        if (!Array.isArray(params) || params.length === 0) return '';
        const timestamp = params[0].value[0];
        const dateStr = formatTimeH(timestamp / 3600000, 'yyyy-MM-dd HH:mm');
        const diffMs = timestamp - nowMs;
        const diffHours = diffMs / 3600000;
        const isNearNow = Math.abs(diffMs) < 6 * 60 * 1000;
        const isFuture = diffMs >= 6 * 60 * 1000;

        let badgeHtml = '';
        if (isNearNow) {
          badgeHtml = `<span style="padding:1px 6px;background:#f43f5e;color:#fff;border-radius:4px;font-size:10px;font-weight:700;">${t('chart.now')}</span>`;
        } else if (isFuture) {
          const futureTag = diffHours < 24 ? `+${diffHours.toFixed(1)}h` : `+${(diffHours / 24).toFixed(1)}d`;
          badgeHtml = `<span style="padding:1px 6px;background:#6366f1;color:#fff;border-radius:4px;font-size:10px;font-weight:700;">${t('chart.future', { tag: futureTag })}</span>`;
        }

        const pt = ptsMap.get(timestamp);
        const dcdtVal = (pt ? pt.e2Dcdt : sim.dCdtAt(timestamp / 3600000)) * sf;
        const dcdtSign = dcdtVal > 0 ? '+' : '';
        const dcdtTrend = dcdtVal > 0.1
          ? `<span style="color:#10b981;font-weight:700;">${t('chart.rising')}</span>`
          : dcdtVal < -0.1
          ? `<span style="color:#f59e0b;font-weight:700;">${t('chart.falling')}</span>`
          : `<span style="color:${isDark ? '#94a3b8' : '#64748b'};font-weight:700;">${t('chart.balanced')}</span>`;

        const divider = isDark ? 'rgba(51,65,85,0.8)' : 'rgba(226,232,240,0.9)';
        const muted = isDark ? '#cbd5e1' : '#64748b';

        let html = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid ${divider};">
            <span style="font-weight:500;color:${muted};">${dateStr}</span>
            ${badgeHtml}
          </div>
        `;
        for (const item of params) {
          const id = String(item.seriesId ?? '');
          if (id.startsWith('__')) continue;
          const val = item.value[1];
          const unit = id === 'cpa' ? 'ng/mL' : id === 'dcdt' ? `${ul}/h` : ul;
          html += `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:12px;padding:1px 0;">
              <span style="display:flex;align-items:center;gap:6px;">
                <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};"></span>
                <span>${item.seriesName}</span>
              </span>
              <span style="font-weight:700;font-variant-numeric:tabular-nums;">${val} ${unit}</span>
            </div>
          `;
        }

        if (pt && Number.isFinite(pt.e2Ci95Low)) {
          html += `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:11px;padding:2px 0;color:${muted};">
              <span>${t('lab.confidence')}</span>
              <span style="font-weight:700;font-family:monospace;">${uFmt(pt.e2Ci95Low, 0)}–${uFmt(pt.e2Ci95High, 0)} ${ul}</span>
            </div>
          `;
        }
        html += `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:11px;padding-top:4px;margin-top:4px;border-top:1px solid ${divider};color:${muted};">
            <span style="display:flex;align-items:center;gap:4px;">
              <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#06b6d4;"></span>
              <span>${t('chart.rateLabel')}</span>
            </span>
            <span style="font-weight:700;font-family:monospace;">${dcdtSign}${dcdtVal.toFixed(1)} ${ul}/h ${dcdtTrend}</span>
          </div>
        `;
        return html;
      },
    },
    legend: {
      data: legendNames,
      type: 'scroll',
      top: 0,
      left: isMobile ? 'center' : undefined,
      right: isMobile ? undefined : 12,
      textStyle: { color: isDark ? '#cbd5e1' : '#475569', fontSize: isMobile ? 10 : 12 },
      pageIconColor: isDark ? '#cbd5e1' : '#475569',
      pageTextStyle: { color: isDark ? '#94a3b8' : '#64748b' },
      icon: 'roundRect',
    },
    grid: {
      left: isMobile ? 8 : '3.5%',
      right: (showCpaAxis && showDcdt.value)
        ? (isMobile ? 54 : '7%')
        : (showCpaAxis || showDcdt.value)
        ? (isMobile ? 30 : '4.5%')
        : (isMobile ? 8 : '3.5%'),
      top: legendTopSpace + axisTopSpace,
      bottom: isMobile ? 40 : 58,
      containLabel: true,
    },
    xAxis: {
      type: 'time',
      boundaryGap: ['0%', '0%'],
      axisLine: { lineStyle: { color: isDark ? '#334155' : '#cbd5e1' } },
      axisLabel: {
        color: isDark ? '#94a3b8' : '#64748b',
        fontSize: isMobile ? 10 : 11,
        hideOverlap: true,
        formatter: (val: number) => {
          const d = new Date(val);
          if (isMobile && d.getHours() === 0 && d.getMinutes() === 0) return `${d.getMonth() + 1}/${d.getDate()}`;
          const hh = d.getHours().toString().padStart(2, '0');
          const mm = d.getMinutes().toString().padStart(2, '0');
          const m = (d.getMonth() + 1).toString().padStart(2, '0');
          const day = d.getDate().toString().padStart(2, '0');
          return `${m}-${day}\n${hh}:${mm}`;
        },
      },
      splitLine: {
        show: true,
        lineStyle: { color: isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.8)', type: 'dashed' },
      },
    },
    yAxis: [
      {
        type: 'value',
        name: isMobile ? `E2 (${ul})` : t('chart.e2Axis', { unit: ul }),
        nameTextStyle: { color: '#ec4899', align: 'left', fontSize: isMobile ? 10 : 12, fontWeight: 'bold' },
        position: 'left',
        axisLine: { show: true, lineStyle: { color: '#ec4899' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 10 : 11 },
        splitLine: { show: true, lineStyle: { color: isDark ? 'rgba(51, 65, 85, 0.4)' : 'rgba(226, 232, 240, 0.8)' } },
      },
      {
        type: 'value',
        name: isMobile ? 'CPA (ng/mL)' : t('chart.cpaAxis'),
        nameTextStyle: { color: '#6366f1', align: 'right', fontSize: isMobile ? 10 : 12, fontWeight: 'bold' },
        position: 'right',
        show: showCpaAxis,
        axisLine: { show: true, lineStyle: { color: '#6366f1' } },
        axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 10 : 11 },
        splitLine: { show: false },
      },
      {
        type: 'value',
        name: isMobile ? 'dC/dt' : t('chart.rateAxis', { unit: ul }),
        nameTextStyle: { color: '#06b6d4', align: 'right', fontSize: isMobile ? 10 : 12, fontWeight: 'bold' },
        position: 'right',
        offset: showCpaAxis ? (isMobile ? 38 : 58) : 0,
        nameGap: showCpaAxis ? 34 : 15,
        show: showDcdt.value,
        axisLine: { show: true, lineStyle: { color: '#06b6d4' } },
        axisLabel: {
          color: isDark ? '#94a3b8' : '#64748b',
          fontSize: isMobile ? 9 : 11,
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
        start: zoomStart.value,
        end: zoomEnd.value,
        bottom: isMobile ? 2 : 8,
        height: isMobile ? 24 : 20,
        borderColor: 'transparent',
        backgroundColor: isDark ? '#1e293b' : '#f1f5f9',
        fillerColor: isDark ? 'rgba(236, 72, 153, 0.25)' : 'rgba(236, 72, 153, 0.2)',
        handleStyle: { color: '#ec4899' },
        textStyle: { color: isDark ? '#94a3b8' : '#64748b', fontSize: isMobile ? 9 : 11 },
      },
      {
        type: 'inside',
        start: zoomStart.value,
        end: zoomEnd.value,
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
    props.simulator,
    props.whatIfSimulator,
    activeSchedule.value,
    props.labs,
    nowTimestamp.value,
    locale.value,
    e2Unit.value,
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
    showUncalibrated.value,
    props.darkMode,
  ],
  () => {
    nextTick(() => {
      updateChartOptions();
    });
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
  });
});

onUnmounted(() => {
  window.removeEventListener('resize', handleResize);
  resizeObserver?.disconnect();
  teardownLightDismiss?.();
  chartInstance?.dispose();
});
</script>

<template>
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-5 flex flex-col gap-3.5 sm:gap-4">
    <!-- Toolbar -->
    <div class="flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <div class="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex-1 sm:flex-none min-w-0" role="radiogroup" :aria-label="t('chart.view')">
          <span class="hidden sm:flex text-xs font-semibold px-2 text-slate-500 dark:text-slate-400 items-center gap-1 shrink-0">
            <Calendar class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('chart.view') }}
          </span>
          <button
            v-for="opt in (['1d', '7d', '15d', '30d', 'all'] as const)"
            :key="opt"
            type="button"
            role="radio"
            :aria-checked="timeWindow === opt"
            @click="timeWindow = opt"
            class="flex-1 sm:flex-none sm:px-3.5 min-h-9 py-1.5 text-xs font-medium rounded-lg transition-colors text-center whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
            :class="timeWindow === opt
              ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm font-semibold'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
          >
            {{ opt === 'all' ? t('chart.all') : opt.toUpperCase() }}
          </button>
        </div>
        <button
          v-if="isZoomed"
          type="button"
          @click="resetZoom"
          class="flex items-center gap-1 min-h-10 px-2.5 text-xs font-semibold rounded-xl border border-pink-200 dark:border-pink-800 text-pink-600 dark:text-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950/40 shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
          :title="t('chart.resetZoom')"
          :aria-label="t('chart.resetZoom')"
        >
          <RotateCcw class="w-3.5 h-3.5" aria-hidden="true" />
          <span class="hidden sm:inline">{{ t('chart.resetZoom') }}</span>
        </button>
        <button
          type="button"
          @click="openSettings"
          class="sm:ml-auto flex items-center gap-1.5 min-h-10 px-2.5 sm:px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
          :title="t('nav.chart')"
          :aria-label="t('nav.chart')"
        >
          <SlidersHorizontal class="w-4 h-4" aria-hidden="true" />
          <span class="hidden sm:inline">{{ t('nav.chart') }}</span>
        </button>
        <button
          type="button"
          @click="exportImage"
          class="flex items-center justify-center min-h-10 min-w-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
          :title="t('chart.exportPng')"
          :aria-label="t('chart.exportPng')"
        >
          <Download class="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <!-- Active settings summary -->
      <button
        type="button"
        @click="openSettings"
        class="flex flex-wrap items-center gap-1.5 text-xs text-left rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        :aria-label="t('nav.chart')"
      >
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
          <Clock class="w-3 h-3" aria-hidden="true" /> {{ t('chart.forecast') }} {{ futureLabel(futureHours) }}
        </span>
        <span v-if="showTargetRange" class="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
          {{ t('chart.target', { min: uFmt(activeTargetRange.min, 0), max: uFmt(activeTargetRange.max, 0) }) }} {{ unitLabel }}
        </span>
        <span
          v-for="tg in DISPLAY_TOGGLES.filter((x) => x.r.value && (x.key !== 'cpa' || hasCpaEvents) && (x.key !== 'scheduled' || scheduleSimulator))"
          :key="tg.key"
          class="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >{{ t(tg.label) }}</span>
      </button>
    </div>

    <!-- Chart Canvas Container & Empty State Guide -->
    <div class="relative w-full h-[320px] sm:h-[460px]">
      <div ref="chartContainer" class="w-full h-full"></div>

      <div
        v-if="simulator.events.length === 0"
        class="absolute inset-0 flex flex-col items-center justify-center bg-white/80 dark:bg-slate-900/85 backdrop-blur-[2px] rounded-2xl p-4 sm:p-6 text-center z-10"
      >
        <div class="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-pink-100 dark:bg-pink-900/40 text-pink-500 flex items-center justify-center mb-2.5 shadow-inner">
          <Pill class="w-6 h-6 sm:w-7 sm:h-7" aria-hidden="true" />
        </div>
        <h2 class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1">
          {{ t('chart.empty') }}
        </h2>
        <p class="text-xs text-slate-500 dark:text-slate-400 max-w-sm mb-4 leading-relaxed">
          {{ t('chart.emptyHint') }}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            @click="emit('openAdd')"
            class="min-h-11 px-4 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors flex items-center gap-1.5"
          >
            <Plus class="w-4 h-4" aria-hidden="true" /> {{ t('chart.firstDose') }}
          </button>
          <button
            type="button"
            @click="emit('openImport')"
            class="min-h-11 px-4 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <Upload class="w-4 h-4" aria-hidden="true" /> {{ t('chart.importEvents') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Frequency Planning Guide Card -->
    <div
      v-if="simulator.events.length > 0 && !isArchivedView"
      class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-gradient-to-r from-pink-50/70 via-indigo-50/50 to-slate-50/70 dark:from-pink-950/20 dark:via-indigo-950/20 dark:to-slate-800/40 rounded-xl border border-pink-100/80 dark:border-pink-900/40 text-xs shadow-sm"
    >
      <div class="flex items-start sm:items-center gap-2.5">
        <div class="w-6 h-6 rounded-lg bg-pink-100 dark:bg-pink-900/60 text-pink-600 dark:text-pink-300 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
          <Sparkles class="w-3.5 h-3.5" aria-hidden="true" />
        </div>
        <div class="text-slate-700 dark:text-slate-300 leading-relaxed flex flex-col gap-0.5">
          <div>
            <span class="font-bold text-slate-900 dark:text-slate-100 mr-1">{{ t('chart.trend') }}</span>
            <span v-if="futurePlanning.peakFound" v-html="peakSentenceHtml"></span>
          </div>
          <div class="text-slate-500 dark:text-slate-400">{{ t(activeSchedule ? 'chart.basisScheduled' : 'chart.basisRecorded') }}</div>
          <div v-if="futurePlanning.isCurrentlyBelow" class="text-amber-700 dark:text-amber-400 font-semibold">
            {{ t('chart.belowTarget', { cur: uFmt(futurePlanning.currentE2), min: uFmt(futurePlanning.targetMin, 0), unit: unitLabel }) }}
          </div>
          <div v-else-if="futurePlanning.dropBelowH !== null" v-html="dropSentenceHtml"></div>
          <div v-else class="text-emerald-700 dark:text-emerald-300 font-medium">
            {{ t('chart.stable', { h: futurePlanning.futureHours, min: uFmt(futurePlanning.targetMin, 0), unit: unitLabel }) }}
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-pink-100/60 dark:border-pink-900/30 flex-wrap">
        <span v-if="futurePlanning.peakFound" class="mr-1">
          {{ t('chart.peak') }} <strong class="text-emerald-600 dark:text-emerald-400 font-bold">{{ uFmt(futurePlanning.peakFutureE2, 0) }} {{ unitLabel }}</strong>
        </span>
        <span>{{ t('chart.trough') }}</span>
        <span class="font-bold text-slate-800 dark:text-slate-200">{{ uFmt(futurePlanning.minFutureE2) }} {{ unitLabel }}</span>
        <span class="text-xs text-slate-400">({{ futurePlanning.minFutureFormatted }})</span>
      </div>
    </div>

    <!-- Active Window Stats Bar -->
    <div v-if="windowStats" class="space-y-1.5">
      <div class="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-0.5">
        <span>{{ t('chart.statsScope') }}</span>
      </div>
      <div
        class="grid grid-cols-2 gap-2 sm:gap-3 bg-slate-50/80 dark:bg-slate-800/40 p-2.5 sm:p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs"
        :class="hasCpaEvents ? 'sm:grid-cols-5' : 'sm:grid-cols-3'"
      >
        <div>
          <div class="text-slate-500 dark:text-slate-400 font-medium">{{ t('chart.e2Average') }}</div>
          <div class="text-sm sm:text-base font-bold text-pink-600 dark:text-pink-400 mt-0.5 tabular-nums">
            {{ uFmt(windowStats.e2Avg) }} <span class="text-xs font-normal text-slate-500">{{ unitLabel }}</span>
          </div>
        </div>
        <div>
          <div class="text-slate-500 dark:text-slate-400 font-medium">{{ t('chart.e2Extremes') }}</div>
          <div class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
            {{ uFmt(windowStats.e2Max, 0) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ uFmt(windowStats.e2Min, 0) }} <span class="text-xs font-normal text-slate-500">{{ unitLabel }}</span>
          </div>
        </div>
        <template v-if="hasCpaEvents">
          <div>
            <div class="text-slate-500 dark:text-slate-400 font-medium">{{ t('chart.cpaAverage') }}</div>
            <div class="text-sm sm:text-base font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 tabular-nums">
              {{ windowStats.cpaAvg.toFixed(1) }} <span class="text-xs font-normal text-slate-500">ng/mL</span>
            </div>
          </div>
          <div>
            <div class="text-slate-500 dark:text-slate-400 font-medium">{{ t('chart.cpaExtremes') }}</div>
            <div class="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
              {{ windowStats.cpaMax.toFixed(1) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ windowStats.cpaMin.toFixed(1) }} <span class="text-xs font-normal text-slate-500">ng/mL</span>
            </div>
          </div>
        </template>
        <div :class="hasCpaEvents ? 'col-span-2 sm:col-span-1' : ''">
          <div class="text-slate-500 dark:text-slate-400 font-medium">{{ t('chart.rateExtremes') }}</div>
          <div class="text-sm sm:text-base font-bold text-cyan-600 dark:text-cyan-400 mt-0.5 truncate tabular-nums">
            {{ windowStats.dcdtMax > 0 ? '+' : '' }}{{ (windowStats.dcdtMax * scaleFactor).toFixed(1) }} <span class="text-xs text-slate-400 font-normal">/</span> {{ (windowStats.dcdtMin * scaleFactor).toFixed(1) }} <span class="text-xs font-normal text-slate-500">/h</span>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Native modal dialog for chart settings -->
  <Teleport to="body">
    <dialog
      ref="settingsDialog"
      closedby="any"
      aria-labelledby="chart-settings-title"
      class="sheet-dialog"
    >
      <div class="sheet-inner">
        <div class="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold">
              <SlidersHorizontal class="w-4 h-4" aria-hidden="true" />
            </div>
            <h1 id="chart-settings-title" class="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">{{ t('nav.chart') }}</h1>
          </div>
          <button
            type="button"
            @click="closeSettings"
            :aria-label="t('entry.close')"
            class="w-10 h-10 grid place-items-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
          >
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div class="space-y-5 overflow-y-auto pr-1 overscroll-contain flex-1 min-h-0">
          <!-- Forecast window -->
          <div class="space-y-2">
            <div id="forecast-group-label" class="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Clock class="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" /> {{ t('nav.forecast') }}
            </div>
            <div class="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl" role="radiogroup" aria-labelledby="forecast-group-label">
              <button
                v-for="h in FUTURE_OPTIONS"
                :key="h"
                type="button"
                role="radio"
                :aria-checked="futureHours === h"
                @click="futureHours = h"
                class="min-h-9 py-1.5 text-xs font-medium rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
                :class="futureHours === h
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-sm font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
              >{{ futureLabel(h) }}</button>
            </div>
          </div>

          <!-- Display toggles -->
          <div class="space-y-2">
            <div class="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Layers class="w-3.5 h-3.5 text-pink-500" aria-hidden="true" /> {{ t('nav.display') }}
            </div>
            <div class="rounded-xl border border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              <label
                v-for="tg in DISPLAY_TOGGLES"
                :key="tg.key"
                class="flex items-center justify-between gap-3 px-3 min-h-11 cursor-pointer"
              >
                <span class="text-xs font-medium text-slate-700 dark:text-slate-200">{{ t(tg.label) }}</span>
                <span class="relative inline-flex items-center">
                  <input type="checkbox" :checked="tg.r.value" @change="tg.r.value = !tg.r.value" class="sr-only peer" />
                  <span class="w-9 h-5 bg-slate-200 rounded-full dark:bg-slate-700 peer-checked:bg-pink-600 transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-pink-400"></span>
                </span>
              </label>
            </div>
          </div>

          <!-- Target range -->
          <div class="space-y-2.5">
            <div class="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <SlidersHorizontal class="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" /> {{ t('nav.target') }}
            </div>
            <label class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 cursor-pointer">
              <div>
                <div class="text-xs font-semibold text-slate-800 dark:text-slate-200">{{ t('chart.enableTarget') }}</div>
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('chart.bandHint') }}</div>
              </div>
              <span class="relative inline-flex items-center shrink-0">
                <input type="checkbox" v-model="showTargetRange" class="sr-only peer" />
                <span class="w-11 h-6 bg-slate-200 rounded-full dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-transform peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-400"></span>
              </span>
            </label>

            <div class="space-y-2">
              <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{{ t('chart.presets') }}</span>
              <label
                v-for="preset in ([
                  { v: '100-200', title: rangeText(100, 200), hint: 'chart.standardHint' },
                  { v: '50-150', title: rangeText(50, 150), hint: 'chart.conservativeHint' },
                  { v: '200-300', title: rangeText(200, 300), hint: 'chart.monoHint' },
                  { v: 'custom', title: t('chart.custom'), hint: 'chart.customHint' },
                ] as const)"
                :key="preset.v"
                class="flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors"
                :class="targetRangeMode === preset.v
                  ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 shadow-sm'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'"
              >
                <input type="radio" :value="preset.v" v-model="targetRangeMode" class="accent-emerald-600 w-4 h-4 shrink-0" />
                <div>
                  <div class="text-xs font-bold">{{ preset.title }}</div>
                  <div class="text-xs text-slate-500 dark:text-slate-400">{{ t(preset.hint) }}</div>
                </div>
              </label>
            </div>

            <div v-if="targetRangeMode === 'custom'" class="space-y-1.5">
              <div class="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 flex items-center gap-3">
                <label class="flex-1">
                  <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">{{ t('chart.min') }}</span>
                  <div class="relative">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      v-model.number="customMinInput"
                      class="w-full min-h-10 pl-2.5 pr-14 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                    />
                    <span class="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">{{ unitLabel }}</span>
                  </div>
                </label>
                <span class="text-slate-400 pt-5" aria-hidden="true">~</span>
                <label class="flex-1">
                  <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">{{ t('chart.max') }}</span>
                  <div class="relative">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      v-model.number="customMaxInput"
                      class="w-full min-h-10 pl-2.5 pr-14 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                    />
                    <span class="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">{{ unitLabel }}</span>
                  </div>
                </label>
              </div>
              <p v-if="(Number(customMin) || 0) >= (Number(customMax) || 0)" class="text-xs text-amber-700 dark:text-amber-400">
                {{ t('chart.orderHint') }}
              </p>
            </div>
          </div>
        </div>

        <div class="pt-3 border-t border-slate-100 dark:border-slate-800 shrink-0">
          <button
            type="button"
            @click="closeSettings"
            class="w-full min-h-11 py-2.5 bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white font-semibold text-xs sm:text-sm rounded-xl shadow transition-colors flex items-center justify-center gap-1.5"
          >
            <Check class="w-4 h-4" aria-hidden="true" /> {{ t('nav.done') }}
          </button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.sheet-dialog {
  @apply bg-transparent text-slate-900 dark:text-slate-100 p-0 w-full max-w-md max-h-[92dvh] sm:max-h-[90dvh] m-auto;
}
.sheet-inner {
  @apply bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-5 sm:p-6 flex flex-col gap-4 max-h-[90dvh] overflow-hidden;
  padding-bottom: max(1.25rem, env(safe-area-inset-bottom));
}
@media (max-width: 639px) {
  .sheet-dialog {
    @apply max-w-none m-0 mt-auto;
  }
  .sheet-inner {
    @apply rounded-b-none border-x-0 border-b-0 max-h-[92dvh];
  }
}
</style>
