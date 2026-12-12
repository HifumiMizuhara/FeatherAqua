<script setup lang="ts">
import { ref, computed } from 'vue';
import { FlaskConical, Plus, Trash2, Cpu, Waves, Sparkles } from 'lucide-vue-next';
import { t, type MessageKey } from '../i18n';
import { createSimulator, type CalibrationSettings } from '../pk/factory';
import { convertToPgMl, CALIBRATION_MODELS, type CalibrationModel, type LabRole } from '../pk/calibration';
import type { DoseEvent, LabResult } from '../types';
import {
  formatTimeH,
  formatDateTimeLocalInput,
  parseDateTimeLocalInput,
} from '../utils/formatters';

const props = defineProps<{
  events: DoseEvent[];
  labs: LabResult[];
  calibration: CalibrationSettings;
}>();

const emit = defineEmits<{
  (e: 'add', lab: LabResult): void;
  (e: 'delete', id: string): void;
  (e: 'update:calibration', v: CalibrationSettings): void;
}>();

const dateStr = ref(formatDateTimeLocalInput(new Date()));
const valueStr = ref('');
const unit = ref<'pg/ml' | 'pmol/l'>('pg/ml');
const error = ref('');

function submit() {
  const v = Number(valueStr.value);
  if (!dateStr.value || !Number.isFinite(v) || v <= 0) {
    error.value = t('lab.invalid');
    return;
  }
  const timeH = parseDateTimeLocalInput(dateStr.value);
  if (!Number.isFinite(timeH)) {
    error.value = t('lab.invalid');
    return;
  }
  error.value = '';
  emit('add', {
    id: `lab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timeH,
    concValue: v,
    unit: unit.value,
  });
  valueStr.value = '';
}

function confirmDelete(id: string) {
  if (confirm(t('lab.confirmDelete'))) emit('delete', id);
}

const simulator = computed(() => createSimulator(props.events, props.labs, props.calibration));

// 診断: 実測 vs モデル(校正前/校正後)
const rows = computed(() => {
  const sim = simulator.value;
  const diag = new Map(sim.getCalibration()?.diagnostics.map((d) => [d.id, d]) ?? []);
  return [...props.labs]
    .sort((a, b) => b.timeH - a.timeH)
    .map((lab) => {
      const obs = convertToPgMl(lab.concValue, lab.unit);
      const raw = sim.rawConcentrationAt(lab.timeH);
      const est = sim.calibrationAt(lab.timeH);
      const role: LabRole | null = diag.get(lab.id)?.role ?? null;
      return {
        lab,
        obs,
        raw,
        cal: est ? est.center : raw,
        ci: est ? est.ci95 : null,
        role,
      };
    });
});

const nowFactor = computed(() => simulator.value.calibrationFactorAt(Date.now() / 3600000));
const isActive = computed(() => props.calibration.enabled && simulator.value.getCalibration() !== null);
const summary = computed(() => simulator.value.getCalibration()?.summary() ?? null);

const MODEL_META: Record<CalibrationModel, { icon: any; label: string; desc: MessageKey }> = {
  ekf: {
    icon: Cpu,
    label: 'EKF',
    desc: 'lab.ekfHint',
  },
  'ou-kalman': {
    icon: Waves,
    label: 'OU-Kalman',
    desc: 'lab.ouHint',
  },
  'hybrid-mipd': {
    icon: Sparkles,
    label: 'Hybrid-MIPD',
    desc: 'lab.mipdHint',
  },
};

const ROLE_LABEL: Record<LabRole, MessageKey> = {
  baseline: 'lab.baseline',
  fit: 'lab.used',
  outlier: 'lab.outlier',
  skipped: 'lab.skipped',
};
const ROLE_TITLE: Partial<Record<LabRole, MessageKey>> = {
  baseline: 'lab.baselineTitle',

  outlier: 'lab.outlierTitle',
  skipped: 'lab.skippedHint',
};

function roleTitle(role: LabRole) {
  const key = ROLE_TITLE[role];
  return key && t(key);
}

const scaleLabels = ['lab.amplitude', 'lab.clearance', 'lab.absorption'] as const;
const pct = (x: number) => `${Math.round(x * 100)}%`;

function setEnabled(v: boolean) {
  emit('update:calibration', { ...props.calibration, enabled: v });
}
function setModel(m: CalibrationModel) {
  emit('update:calibration', { ...props.calibration, model: m });
}
function setMode(m: 'causal' | 'retrospective') {
  emit('update:calibration', { ...props.calibration, mode: m });
}
</script>

<template>
  <section class="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm">
    <div class="flex items-center gap-2 p-3.5 sm:p-5">
      <span class="flex items-center gap-2 min-w-0">
        <span class="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
          <FlaskConical class="w-4 h-4" />
        </span>
        <span class="min-w-0">
          <span class="block text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('lab.title') }}</span>
          <span class="block text-[11px] text-slate-500 dark:text-slate-400">
            {{ labs.length === 0
              ? t('lab.subtitle')
              : !calibration.enabled
                ? t('lab.disabled', { n: labs.length })
                : isActive
                  ? t('lab.modelSummary', { m: MODEL_META[calibration.model].label, n: labs.length, f: nowFactor.toFixed(2) })
                  : t('lab.needsTest', { n: labs.length }) }}
          </span>
        </span>
      </span>
    </div>

    <div class="px-3.5 sm:px-5 pb-4 sm:pb-5 space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
      <!-- 入力フォーム -->
      <form class="grid grid-cols-1 sm:grid-cols-[1fr_8rem_7rem_auto] gap-2 items-end" @submit.prevent="submit">
        <label class="text-[11px] font-semibold text-slate-500 block">
          {{ t('lab.time') }}
          <input v-model="dateStr" type="datetime-local" class="mt-1 w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500" />
        </label>
        <label class="text-[11px] font-semibold text-slate-500 block">
          {{ t('lab.concentration') }}
          <input v-model="valueStr" type="number" step="any" min="0" inputmode="decimal" placeholder="150" class="mt-1 w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500" />
        </label>
        <label class="text-[11px] font-semibold text-slate-500 block">
          {{ t('lab.unit') }}
          <select v-model="unit" class="mt-1 w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500">
            <option value="pg/ml">pg/mL</option>
            <option value="pmol/l">pmol/L</option>
          </select>
        </label>
        <button type="submit" class="flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm">
          <Plus class="w-3.5 h-3.5" /> {{ t('lab.add') }}
        </button>
      </form>
      <p v-if="error" class="text-[11px] text-rose-600">{{ error }}</p>

      <!-- 校正設定 -->
      <div class="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2.5">
        <label class="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
          <span>{{ t('lab.enable') }}</span>
          <input type="checkbox" :checked="calibration.enabled" @change="setEnabled(($event.target as HTMLInputElement).checked)" class="w-4 h-4 accent-pink-600" />
        </label>
        <div class="space-y-2.5" :class="calibration.enabled ? '' : 'opacity-50 pointer-events-none'">
          <div>
            <div class="text-[11px] font-semibold text-slate-500 mb-1">{{ t('lab.model') }}</div>
            <div class="grid grid-cols-3 gap-1.5">
              <button
                v-for="m in CALIBRATION_MODELS"
                :key="m"
                type="button"
                @click="setModel(m)"
                class="flex items-center justify-center gap-1 px-2 py-1.5 text-xs rounded-lg border transition-colors min-w-0"
                :class="calibration.model === m
                  ? 'bg-pink-600 text-white border-pink-600 font-semibold'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'"
              >
                <component :is="MODEL_META[m].icon" class="w-3.5 h-3.5 shrink-0" />
                <span class="truncate">{{ MODEL_META[m].label }}</span>
              </button>
            </div>
            <p class="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{{ t(MODEL_META[calibration.model].desc) }}</p>
          </div>

          <div>
            <div class="text-[11px] font-semibold text-slate-500 mb-1">{{ t('lab.timeMode') }}</div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="m in (['causal', 'retrospective'] as const)"
                :key="m"
                type="button"
                @click="setMode(m)"
                class="px-2.5 py-1 text-xs rounded-lg border transition-colors"
                :class="calibration.mode === m
                  ? 'bg-pink-600 text-white border-pink-600 font-semibold'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'"
              >
                {{ m === 'causal' ? t('lab.causal') : t('lab.retrospective') }}
              </button>
            </div>
            <p class="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {{ calibration.mode === 'causal'
                ? t('lab.causalHint')
                : t('lab.retrospectiveHint') }}
              {{ t('lab.baselineHint') }}
            </p>
          </div>

          <!-- モデル別サマリ -->
          <div v-if="isActive && summary" class="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
            <template v-if="summary.model === 'ekf'">
              <div class="flex flex-wrap gap-x-3 gap-y-0.5">
                <span>{{ t('lab.amplitude') }} <b>×{{ summary.thetaS.toFixed(2) }}</b></span>
                <span>{{ t('lab.clearance') }} <b>×{{ summary.thetaK.toFixed(2) }}</b></span>
                <span>{{ t('lab.convergence') }} <b>{{ pct(summary.convergence) }}</b></span>
                <span>{{ t('lab.postDoseCount', { n: summary.postDoseCount }) }}</span>
              </div>
            </template>
            <template v-else-if="summary.model === 'ou-kalman'">
              <div>{{ t('lab.usedCount', { n: summary.activeCount }) }}</div>
            </template>
            <template v-else>
              <div class="flex flex-wrap gap-x-3 gap-y-0.5">
                <span v-for="(lbl, i) in scaleLabels" :key="lbl" :title="t('lab.gain', { g: pct(summary.informationGain[i]) })">
                  {{ t(lbl) }} <b>×{{ summary.scales[i].toFixed(2) }}</b>
                  <span v-if="summary.priorDominated[i]" class="text-slate-400">({{ t('lab.insufficient') }})</span>
                  <span v-else class="text-slate-400">({{ t('lab.gain', { g: pct(summary.informationGain[i]) }) }})</span>
                </span>
              </div>
              <div class="text-slate-400">
                {{ t('lab.postDoseCount', { n: summary.nPostDose }) }} ·
                {{ summary.gpActive ? t('lab.gpEnabled') : t('lab.gpDisabled') }}
              </div>
            </template>
            <div v-if="summary.baseline > 0" class="text-slate-400">{{ t('lab.baselineValue', { b: summary.baseline.toFixed(1) }) }}</div>
          </div>
        </div>
      </div>

      <!-- 一覧 -->
      <div v-if="rows.length" class="overflow-x-auto">
        <table class="w-full text-left text-xs border-collapse min-w-[30rem]">
          <thead>
            <tr class="border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold">
              <th class="py-2 px-2">{{ t('lab.time') }}</th>
              <th class="py-2 px-2 text-right">{{ t('lab.measured') }}</th>
              <th class="py-2 px-2 text-right">{{ t('lab.predicted') }}</th>
              <th class="py-2 px-2 text-right">{{ t('lab.adjusted') }} <span class="font-normal">(95% CI)</span></th>
              <th class="py-2 px-2 w-8"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.lab.id" class="border-b border-slate-100 dark:border-slate-800/60">
              <td class="py-2 px-2 whitespace-nowrap text-slate-700 dark:text-slate-200">{{ formatTimeH(r.lab.timeH) }}</td>
              <td class="py-2 px-2 text-right font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                {{ r.lab.concValue }} {{ r.lab.unit === 'pg/ml' ? 'pg/mL' : 'pmol/L' }}
                <span v-if="r.lab.unit !== 'pg/ml'" class="block text-[10px] font-normal text-slate-400">≈ {{ r.obs.toFixed(1) }} pg/mL</span>
              </td>
              <td class="py-2 px-2 text-right text-slate-600 dark:text-slate-300">{{ r.raw.toFixed(1) }}</td>
              <td class="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                <template v-if="isActive">
                  {{ r.cal.toFixed(1) }}
                  <span v-if="r.ci" class="block text-[10px] text-slate-400 whitespace-nowrap">{{ r.ci[0].toFixed(0) }}–{{ r.ci[1].toFixed(0) }}</span>
                  <span
                    v-if="r.role && r.role !== 'fit'"
                    class="block text-[10px]"
                    :class="r.role === 'baseline' ? 'text-sky-600 dark:text-sky-400' : 'text-amber-600'"
                    :title="roleTitle(r.role)"
                  >{{ t(ROLE_LABEL[r.role]) }}</span>
                </template>
                <template v-else>—</template>
              </td>
              <td class="py-2 px-2">
                <button class="text-slate-400 hover:text-red-600" :title="t('events.delete')" @click="confirmDelete(r.lab.id)">
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-xs text-slate-400 text-center py-2">{{ t('lab.empty') }}</p>
    </div>
  </section>
</template>
