<script setup lang="ts">
import { ref, computed, watch, onUnmounted, nextTick } from 'vue';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { LabResult, LabBiomarkers } from '../types';
import { formatTimeH } from '../utils/formatters';
import { t } from '../i18n';

echarts.use([LineChart, TooltipComponent, GridComponent, LegendComponent, CanvasRenderer]);

const props = defineProps<{
  labs: LabResult[];
  darkMode?: boolean;
}>();

const chartEl = ref<HTMLDivElement | null>(null);
let chart: echarts.ECharts | null = null;
let ro: ResizeObserver | null = null;

const KEYS: { key: keyof Omit<LabBiomarkers, 'tUnit'>; label: string; color: string }[] = [
  { key: 't', label: 'T', color: '#6366f1' },
  { key: 'lh', label: 'LH', color: '#10b981' },
  { key: 'fsh', label: 'FSH', color: '#06b6d4' },
  { key: 'shbg', label: 'SHBG', color: '#f59e0b' },
  { key: 'prl', label: 'PRL', color: '#ec4899' },
  { key: 'e1', label: 'E1', color: '#a855f7' },
  { key: 'alt', label: 'ALT', color: '#ef4444' },
  { key: 'ast', label: 'AST', color: '#f97316' },
];

const availableSeries = computed(() => {
  const sorted = [...props.labs].sort((a, b) => a.timeH - b.timeH);
  return KEYS.map((def) => {
    const data = sorted
      .filter((l) => l.biomarkers?.[def.key] != null)
      .map((l) => [Math.round(l.timeH * 3600000), l.biomarkers![def.key] as number]);
    return { ...def, data };
  }).filter((s) => s.data.length >= 2);
});

function render() {
  if (!chart || availableSeries.value.length === 0) return;
  const isDark = props.darkMode;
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
        let html = `<div style="font-weight:600;margin-bottom:3px;">${formatTimeH(params[0].value[0] / 3600000, 'yyyy-MM-dd')}</div>`;
        for (const p of params) {
          html += `<div style="display:flex;justify-content:space-between;gap:10px;"><span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${p.color};margin-right:4px;"></span>${p.seriesName}</span><b>${p.value[1]}</b></div>`;
        }
        return html;
      },
    },
    legend: {
      type: 'scroll',
      top: 0,
      textStyle: { color: isDark ? '#cbd5e1' : '#475569', fontSize: 11 },
    },
    grid: { left: 10, right: 12, top: 32, bottom: 24, containLabel: true },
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
      axisLabel: { color: isDark ? '#94a3b8' : '#64748b', fontSize: 10 },
      splitLine: { lineStyle: { color: isDark ? 'rgba(51,65,85,0.35)' : 'rgba(226,232,240,0.8)' } },
    },
    series: availableSeries.value.map((s) => ({
      name: s.label,
      type: 'line',
      data: s.data,
      symbolSize: 6,
      lineStyle: { width: 2, color: s.color },
      itemStyle: { color: s.color },
    })),
  }, true);
}

watch([availableSeries, () => props.darkMode], () => nextTick(render));

watch(chartEl, (el) => {
  if (!el) {
    ro?.disconnect();
    ro = null;
    chart?.dispose();
    chart = null;
    return;
  }
  chart = echarts.init(el);
  render();
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => chart?.resize());
    ro.observe(el);
  }
});

onUnmounted(() => {
  ro?.disconnect();
  chart?.dispose();
});
</script>

<template>
  <div v-if="availableSeries.length > 0" class="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3 sm:p-4 space-y-2">
    <h3 class="text-xs font-bold text-slate-800 dark:text-slate-100">{{ t('lab.biomarkersChart') }}</h3>
    <div ref="chartEl" class="w-full h-48"></div>
  </div>
</template>
