<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import * as echarts from 'echarts/core';
import { LineChart, ScatterChart } from 'echarts/charts';
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { DoseEvent, LabResult, CalibrationMode } from '../types';
import { createSimulator } from '../pk/factory';
import { convertToPgMl, CALIBRATION_MODELS, type CalibrationModel } from '../pk/calibration';
import { useE2Unit } from '../composables/useUnit';
import { useNow } from '../composables/useNow';
import { formatTimeH } from '../utils/formatters';
import { t } from '../i18n';

echarts.use([LineChart, ScatterChart, TooltipComponent, GridComponent, LegendComponent, CanvasRenderer]);

const props = defineProps<{
  events: DoseEvent[];
  labs: LabResult[];
  mode: CalibrationMode;
  darkMode?: boolean;
}>();

const { e2Unit, unitLabel, fromPgMl, formatE2 } = useE2Unit();
const nowMs = useNow();

const chartEl = ref<HTMLDivElement | null>(null);
let chart: echarts.ECharts | null = null;
let ro: ResizeObserver | null = null;

const activeLabs = computed(() =>
  props.labs.filter((l) => !l.excluded).sort((a, b) => a.timeH - b.timeH)
);

const MODEL_COLORS: Record<'raw' | CalibrationModel, string> = {
  raw: '#64748b',
  ekf: '#ec4899',
  'ou-kalman': '#06b6d4',
  'hybrid-mipd': '#8b5cf6',
};

const MODEL_NAMES: Record<'raw' | CalibrationModel, () => string> = {
  raw: () => t('chart.uncalibrated'),
  ekf: () => 'EKF',
  'ou-kalman': () => 'OU-Kalman',
  'hybrid-mipd': () => 'Hybrid-MIPD',
};

const comparison = computed(() => {
  if (props.events.length === 0 || activeLabs.value.length === 0) return null;
  const nowH = nowMs.value / 3600000;
  const rawSim = createSimulator(props.events, [], { enabled: false, model: 'ekf', mode: props.mode });
  const sims = {
    raw: rawSim,
    ekf: createSimulator(props.events, activeLabs.value, { enabled: true, model: 'ekf', mode: props.mode }),
    'ou-kalman': createSimulator(props.events, activeLabs.value, { enabled: true, model: 'ou-kalman', mode: props.mode }),
    'hybrid-mipd': createSimulator(props.events, activeLabs.value, { enabled: true, model: 'hybrid-mipd', mode: props.mode }),
  };

  const keys: ('raw' | CalibrationModel)[] = ['raw', ...CALIBRATION_MODELS];
  const metrics = keys.map((k) => {
    const s = sims[k];
    let absSum = 0;
    let sqSum = 0;
    let pctSum = 0;
    let n = 0;
    for (const l of activeLabs.value) {
      const obs = convertToPgMl(l.concValue, l.unit);
      if (obs <= 0) continue;
      const pred = s.concentrationAt(l.timeH);
      const err = pred - obs;
      absSum += Math.abs(err);
      sqSum += err * err;
      pctSum += Math.abs(err / obs);
      n++;
    }
    return {
      key: k,
      label: MODEL_NAMES[k](),
      color: MODEL_COLORS[k],
      maePg: n ? absSum / n : 0,
      rmsePg: n ? Math.sqrt(sqSum / n) : 0,
      mape: n ? (pctSum / n) * 100 : 0,
      nowPg: s.concentrationAt(nowH),
    };
  });

  const minLabH = activeLabs.value[0].timeH;
  const maxLabH = Math.max(activeLabs.value[activeLabs.value.length - 1].timeH, nowH - props.events[props.events.length - 1].timeH < 24 * 120 ? nowH : activeLabs.value[activeLabs.value.length - 1].timeH);
  const startH = Math.max(props.events[0].timeH, minLabH - 48);
  const endH = maxLabH + 24;
  const steps = 160;
  const dt = Math.max(0.5, (endH - startH) / steps);
  const gridTimes: number[] = [];
  for (let h = startH; h <= endH; h += dt) gridTimes.push(h);

  const seriesData = Object.fromEntries(
    keys.map((k) => [
      k,
      gridTimes.map((h) => [Math.round(h * 3600000), Math.round(fromPgMl(sims[k].concentrationAt(h)) * 10) / 10]),
    ])
  ) as Record<'raw' | CalibrationModel, [number, number][]>;

  const bestKey = metrics
    .filter((m) => m.key !== 'raw')
    .reduce<(typeof metrics)[number] | null>((best, cur) => (!best || cur.rmsePg < best.rmsePg ? cur : best), null)?.key ?? null;

  return { metrics, seriesData, bestKey };
});

function render() {
  if (!chart || !comparison.value) return;
  const isDark = props.darkMode;
  const ul = unitLabel.value;
  const { seriesData } = comparison.value;
  const labPoints = activeLabs.value.map((l) => [
    Math.round(l.timeH * 3600000),
    Math.round(fromPgMl(convertToPgMl(l.concValue, l.unit)) * 10) / 10,
  ]);

  chart.setOption({
    animation: false,
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: isDark ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.97)',
      borderColor: isDark ? '#334155' : '#e2e8f0',
      textStyle: { color: isDark ? '#f1f5f9' : '#0f172a', fontSize: 11 },
      formatter: (params: any) => {
        if (!Array.isArray(params) || !params.length) return '';
        const ts = params[0].value[0];
        let html = `<div style="font-weight:600;margin-bottom:4px;">${formatTimeH(ts / 3600000, 'MM-dd HH:mm')}</div>`;
        for (const p of params) {
          html += `<div style="display:flex;justify-content:space-between;gap:12px;"><span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${p.color};margin-right:5px;"></span>${p.seriesName}</span><b>${p.value[1]} ${ul}</b></div>`;
        }
        return html;
      },
    },
    legend: {
      type: 'scroll',
      top: 0,
      textStyle: { color: isDark ? '#cbd5e1' : '#475569', fontSize: 11 },
    },
    grid: { left: 10, right: 12, top: 34, bottom: 26, containLabel: true },
    xAxis: {
      type: 'time',
      axisLabel: {
        color: isDark ? '#94a3b8' : '#64748b',
        fontSize: 10,
        hideOverlap: true,
        formatter: (v: number) => {
          const d = new Date(v);
          return `${d.getMonth() + 1}/${d.getDate()}`;
        },
      },
      splitLine: { lineStyle: { color: isDark ? 'rgba(51,65,85,0.35)' : 'rgba(226,232,240,0.8)', type: 'dashed' } },
    },
    yAxis: {
      type: 'value',
      name: ul,
      nameTextStyle: { color: isDark ? '#94a3b8' : '#64748b', fontSize: 10 },
      axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: 10 },
      splitLine: { lineStyle: { color: isDark ? 'rgba(51,65,85,0.35)' : 'rgba(226,232,240,0.8)' } },
    },
    series: [
      { name: MODEL_NAMES.raw(), type: 'line', showSymbol: false, data: seriesData.raw, lineStyle: { width: 1.5, type: 'dotted', color: MODEL_COLORS.raw }, itemStyle: { color: MODEL_COLORS.raw } },
      { name: 'EKF', type: 'line', showSymbol: false, data: seriesData.ekf, lineStyle: { width: 2, color: MODEL_COLORS.ekf }, itemStyle: { color: MODEL_COLORS.ekf } },
      { name: 'OU-Kalman', type: 'line', showSymbol: false, data: seriesData['ou-kalman'], lineStyle: { width: 2, color: MODEL_COLORS['ou-kalman'] }, itemStyle: { color: MODEL_COLORS['ou-kalman'] } },
      { name: 'Hybrid-MIPD', type: 'line', showSymbol: false, data: seriesData['hybrid-mipd'], lineStyle: { width: 2, color: MODEL_COLORS['hybrid-mipd'] }, itemStyle: { color: MODEL_COLORS['hybrid-mipd'] } },
      { name: t('lab.measuredE2'), type: 'scatter', symbol: 'diamond', symbolSize: 10, data: labPoints, itemStyle: { color: '#e11d48', borderColor: isDark ? '#0f172a' : '#fff', borderWidth: 1.5 }, z: 10 },
    ],
  }, true);
}

watch([comparison, () => props.darkMode, e2Unit], () => nextTick(render));

onMounted(() => {
  nextTick(() => {
    if (!chartEl.value) return;
    chart = echarts.init(chartEl.value);
    render();
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => chart?.resize());
      ro.observe(chartEl.value);
    }
  });
});

onUnmounted(() => {
  ro?.disconnect();
  chart?.dispose();
});
</script>

<template>
  <div v-if="comparison" class="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3 sm:p-4 space-y-3">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-xs font-bold text-slate-800 dark:text-slate-100">{{ t('lab.compareTitle') }}</h3>
      <span class="text-[10px] text-slate-500 dark:text-slate-400">
        {{ mode === 'causal' ? t('lab.causal') : t('lab.retrospective') }}
      </span>
    </div>

    <div ref="chartEl" class="w-full h-56 sm:h-64"></div>

    <div class="overflow-x-auto rounded-lg" tabindex="0" role="region" aria-labelledby="lab-compare-caption">
      <table class="w-full text-xs text-left border-separate border-spacing-0 tabular-nums">
        <caption id="lab-compare-caption" class="sr-only">{{ t('lab.compareTitle') }}</caption>
        <thead>
          <tr class="text-slate-500 dark:text-slate-400 font-semibold">
            <th scope="col" class="sticky left-0 z-10 bg-slate-50 dark:bg-slate-900 py-1.5 px-2 border-b border-slate-200 dark:border-slate-700">{{ t('lab.model') }}</th>
            <th scope="col" class="py-1.5 px-2 text-right border-b border-slate-200 dark:border-slate-700">MAE ({{ unitLabel }})</th>
            <th scope="col" class="py-1.5 px-2 text-right border-b border-slate-200 dark:border-slate-700">RMSE ({{ unitLabel }})</th>
            <th scope="col" class="py-1.5 px-2 text-right border-b border-slate-200 dark:border-slate-700">MAPE</th>
            <th scope="col" class="py-1.5 px-2 text-right border-b border-slate-200 dark:border-slate-700">{{ t('lab.nowEstimate') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="m in comparison.metrics"
            :key="m.key"
            :class="m.key === comparison.bestKey ? 'bg-violet-50/70 dark:bg-violet-950/30' : ''"
          >
            <th
              scope="row"
              class="sticky left-0 py-1.5 px-2 font-semibold whitespace-nowrap border-b border-slate-100 dark:border-slate-800"
              :class="m.key === comparison.bestKey ? 'bg-violet-50 dark:bg-slate-900 text-violet-800 dark:text-violet-200' : 'bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100'"
            >
              <span class="inline-block w-2 h-2 rounded-full mr-1.5" :style="{ background: m.color }" aria-hidden="true"></span>
              {{ m.label }}
            </th>
            <td class="py-1.5 px-2 text-right border-b border-slate-100 dark:border-slate-800">{{ formatE2(m.maePg) }}</td>
            <td class="py-1.5 px-2 text-right border-b border-slate-100 dark:border-slate-800" :class="{ 'font-bold text-violet-700 dark:text-violet-300': m.key === comparison.bestKey }">{{ formatE2(m.rmsePg) }}</td>
            <td class="py-1.5 px-2 text-right border-b border-slate-100 dark:border-slate-800">{{ m.mape.toFixed(1) }}%</td>
            <td class="py-1.5 px-2 text-right font-semibold border-b border-slate-100 dark:border-slate-800">{{ formatE2(m.nowPg) }} {{ unitLabel }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
