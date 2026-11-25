<script setup lang="ts">
import { ref, computed } from 'vue';
import { FlaskConical, Plus, Trash2, Cpu, Waves, Sparkles } from 'lucide-vue-next';
import { t } from '../i18n';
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
    error.value = t('请输入有效的时间和大于 0 的浓度值');
    return;
  }
  const timeH = parseDateTimeLocalInput(dateStr.value);
  if (!Number.isFinite(timeH)) {
    error.value = t('请输入有效的时间和大于 0 的浓度值');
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
  if (confirm(t('确定要删除这条验血记录吗？'))) emit('delete', id);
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

const MODEL_META: Record<CalibrationModel, { icon: any; label: string; desc: string }> = {
  ekf: {
    icon: Cpu,
    label: 'EKF',
    desc: '扩展卡尔曼滤波：每次验血在线更新“幅度”和“清除速度”两个个人参数，并给出置信区间。',
  },
  'ou-kalman': {
    icon: Waves,
    label: 'OU-Kalman',
    desc: 'OU 卡尔曼：把实测/预测的对数比视为随时间回归 0 的随机过程，只做乘法校正，系数以约 7 天的半衰期回归 1.0。',
  },
  'hybrid-mipd': {
    icon: Sparkles,
    label: 'Hybrid-MIPD',
    desc: 'Hybrid-MIPD：以群体药代模型为先验、只用你自己的验血做稳健的最大后验估计（幅度/清除/吸收），数据足够时再加高斯过程残差修正。',
  },
};

const ROLE_LABEL: Record<LabRole, string> = {
  baseline: '基线',
  fit: '已使用',
  outlier: '离群',
  skipped: '未使用',
};
const ROLE_TITLE: Record<LabRole, string> = {
  baseline: '首次用药前的验血，作为内源性基线 E2 计入',
  fit: '',
  outlier: '与模型偏差较大，已降低权重',
  skipped: '预测值过低或与实测相差过大，未用于校准',
};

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
          <span class="block text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('验血记录与校准') }}</span>
          <span class="block text-[11px] text-slate-500 dark:text-slate-400">
            {{ labs.length === 0
              ? t('录入实测 E2 浓度，用个人数据校准模拟曲线')
              : !calibration.enabled
                ? t('{n} 条验血 · 校准已关闭', { n: labs.length })
                : isActive
                  ? t('已校准 ({m}) · {n} 条验血 · 当前系数 ×{f}', { m: MODEL_META[calibration.model].label, n: labs.length, f: nowFactor.toFixed(2) })
                  : t('{n} 条验血 · 需要至少 1 条用药后的验血才会校准', { n: labs.length }) }}
          </span>
        </span>
      </span>
    </div>

    <div class="px-3.5 sm:px-5 pb-4 sm:pb-5 space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
      <!-- 入力フォーム -->
      <form class="grid grid-cols-1 sm:grid-cols-[1fr_8rem_7rem_auto] gap-2 items-end" @submit.prevent="submit">
        <label class="text-[11px] font-semibold text-slate-500 block">
          {{ t('采血时间') }}
          <input v-model="dateStr" type="datetime-local" class="mt-1 w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500" />
        </label>
        <label class="text-[11px] font-semibold text-slate-500 block">
          {{ t('E2 浓度') }}
          <input v-model="valueStr" type="number" step="any" min="0" inputmode="decimal" placeholder="150" class="mt-1 w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500" />
        </label>
        <label class="text-[11px] font-semibold text-slate-500 block">
          {{ t('单位') }}
          <select v-model="unit" class="mt-1 w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-pink-500">
            <option value="pg/ml">pg/mL</option>
            <option value="pmol/l">pmol/L</option>
          </select>
        </label>
        <button type="submit" class="flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm">
          <Plus class="w-3.5 h-3.5" /> {{ t('添加') }}
        </button>
      </form>
      <p v-if="error" class="text-[11px] text-rose-600">{{ error }}</p>

      <!-- 校正設定 -->
      <div class="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2.5">
        <label class="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
          <span>{{ t('用验血结果校准曲线') }}</span>
          <input type="checkbox" :checked="calibration.enabled" @change="setEnabled(($event.target as HTMLInputElement).checked)" class="w-4 h-4 accent-pink-600" />
        </label>
        <div class="space-y-2.5" :class="calibration.enabled ? '' : 'opacity-50 pointer-events-none'">
          <div>
            <div class="text-[11px] font-semibold text-slate-500 mb-1">{{ t('校准模型') }}</div>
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
            <div class="text-[11px] font-semibold text-slate-500 mb-1">{{ t('时间语义') }}</div>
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
                {{ m === 'causal' ? t('因果模式') : t('回溯模式') }}
              </button>
            </div>
            <p class="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {{ calibration.mode === 'causal'
                ? t('因果模式：每个时间点只使用此前的验血结果，新增记录不会改写过去。')
                : t('回溯模式：后续的验血结果也会修正过去的估计，适合事后回顾，但曲线会随新数据变化。') }}
              {{ t('首次用药前的验血会作为内源性基线计入。') }}
            </p>
          </div>

          <!-- モデル別サマリ -->
          <div v-if="isActive && summary" class="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
            <template v-if="summary.model === 'ekf'">
              <div class="flex flex-wrap gap-x-3 gap-y-0.5">
                <span>{{ t('幅度') }} <b>×{{ summary.thetaS.toFixed(2) }}</b></span>
                <span>{{ t('清除速度') }} <b>×{{ summary.thetaK.toFixed(2) }}</b></span>
                <span>{{ t('收敛度') }} <b>{{ pct(summary.convergence) }}</b></span>
                <span>{{ t('用药后验血 {n} 条', { n: summary.postDoseCount }) }}</span>
              </div>
            </template>
            <template v-else-if="summary.model === 'ou-kalman'">
              <div>{{ t('用于校准的验血 {n} 条', { n: summary.activeCount }) }}</div>
            </template>
            <template v-else>
              <div class="flex flex-wrap gap-x-3 gap-y-0.5">
                <span v-for="(lbl, i) in ['幅度', '清除速度', '吸收速度']" :key="lbl" :title="t('信息增益 {g}', { g: pct(summary.informationGain[i]) })">
                  {{ t(lbl) }} <b>×{{ summary.scales[i].toFixed(2) }}</b>
                  <span v-if="summary.priorDominated[i]" class="text-slate-400">({{ t('数据不足，接近群体值') }})</span>
                  <span v-else class="text-slate-400">({{ t('信息增益 {g}', { g: pct(summary.informationGain[i]) }) }})</span>
                </span>
              </div>
              <div class="text-slate-400">
                {{ t('用药后验血 {n} 条', { n: summary.nPostDose }) }} ·
                {{ summary.gpActive ? t('高斯过程残差修正：启用') : t('高斯过程残差修正：未启用（需 ≥3 条）') }}
              </div>
            </template>
            <div v-if="summary.baseline > 0" class="text-slate-400">{{ t('内源性基线 {b} pg/mL', { b: summary.baseline.toFixed(1) }) }}</div>
          </div>
        </div>
      </div>

      <!-- 一覧 -->
      <div v-if="rows.length" class="overflow-x-auto">
        <table class="w-full text-left text-xs border-collapse min-w-[30rem]">
          <thead>
            <tr class="border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold">
              <th class="py-2 px-2">{{ t('采血时间') }}</th>
              <th class="py-2 px-2 text-right">{{ t('实测') }}</th>
              <th class="py-2 px-2 text-right">{{ t('模型预测') }}</th>
              <th class="py-2 px-2 text-right">{{ t('校准后') }} <span class="font-normal">(95% CI)</span></th>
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
                    :title="t(ROLE_TITLE[r.role])"
                  >{{ t(ROLE_LABEL[r.role]) }}</span>
                </template>
                <template v-else>—</template>
              </td>
              <td class="py-2 px-2">
                <button class="text-slate-400 hover:text-red-600" :title="t('删除')" @click="confirmDelete(r.lab.id)">
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-xs text-slate-400 text-center py-2">{{ t('暂无验血记录') }}</p>
    </div>
  </section>
</template>
