<script setup lang="ts">
import ChoiceGroup from './ChoiceGroup.vue';
import { ref, computed, nextTick, onActivated, watch } from 'vue';
import { FlaskConical, Plus, Trash2, Edit2, Eye, EyeOff, Check, X, Cpu, Waves, Sparkles, ChevronDown, BarChart3 } from 'lucide-vue-next';
import { t, type MessageKey } from '../i18n';
import { normalizeRoute, type PkSimulator } from '../pk/pk_model';
import { convertToPgMl, CALIBRATION_MODELS, type CalibrationModel, type LabAssay, type LabBiomarkers, type LabRole } from '../pk/calibration';
import type { CalibrationSettings } from '../pk/factory';
import type { LabResult } from '../types';
import { useNow } from '../composables/useNow';
import { useE2Unit } from '../composables/useUnit';
import { askConfirm } from '../composables/useConfirm';
import LabComparisonChart from './LabComparisonChart.vue';
import BiomarkerTrendChart from './BiomarkerTrendChart.vue';
import {
  formatTimeH,
  formatDateTimeLocalInput,
  parseDateTimeLocalInput,
  timeHToDate,
} from '../utils/formatters';

const PMOL_PER_PG = 3.671;

const props = defineProps<{
  simulator: PkSimulator;
  labs: LabResult[];
  calibration: CalibrationSettings;
  darkMode?: boolean;
}>();

const emit = defineEmits<{
  (e: 'add', lab: LabResult): void;
  (e: 'update', lab: LabResult): void;
  (e: 'toggleExclude', id: string): void;
  (e: 'delete', id: string): void;
  (e: 'update:calibration', v: CalibrationSettings): void;
}>();

const nowMs = useNow();
const { unitLabel, formatE2, scaleFactor } = useE2Unit();

const editingId = ref<string | null>(null);
const dateStr = ref(formatDateTimeLocalInput(new Date()));
const valueStr = ref<string | number>('');
const unit = ref<'pg/ml' | 'pmol/l'>('pg/ml');
const assay = ref<'' | LabAssay>('');
const note = ref('');
const showBiomarkersForm = ref(false);
const showCompare = ref(false);
const showForm = ref(false);
// Without any record the form is the only thing to do here.
const formOpen = computed(() => showForm.value || props.labs.length === 0);
const PAGE_SIZE = 10;
const visibleCount = ref(PAGE_SIZE);
const bmT = ref<string | number>('');
const bmTUnit = ref<'ng/dl' | 'nmol/l' | 'ng/ml'>('ng/dl');
const bmLh = ref<string | number>('');
const bmFsh = ref<string | number>('');
const bmShbg = ref<string | number>('');
const bmPrl = ref<string | number>('');
const bmE1 = ref<string | number>('');
const bmAlt = ref<string | number>('');
const bmAst = ref<string | number>('');
const error = ref('');
const formArea = ref<HTMLElement>();
const valueInput = ref<HTMLInputElement>();
let editTrigger: HTMLElement | null = null;

const formKey = () => JSON.stringify([
  dateStr.value, String(valueStr.value), unit.value, assay.value, note.value, bmTUnit.value,
  ...[bmT, bmLh, bmFsh, bmShbg, bmPrl, bmE1, bmAlt, bmAst].map((r) => String(r.value)),
]);
let pristine = formKey();

// The panel stays alive across tabs: keep a draft, but refresh the default time of an untouched form.
onActivated(() => {
  if (editingId.value || formKey() !== pristine) return;
  dateStr.value = formatDateTimeLocalInput(new Date());
  pristine = formKey();
});

// The edited record can vanish through undo, import or another browser tab; keep the input as a new one.
watch(() => props.labs, (labs) => {
  if (editingId.value && !labs.some((l) => l.id === editingId.value)) {
    editingId.value = null;
    pristine = '';
  }
});

function resetBiomarkers() {
  bmT.value = bmLh.value = bmFsh.value = bmShbg.value = bmPrl.value = bmE1.value = bmAlt.value = bmAst.value = '';
  bmTUnit.value = 'ng/dl';
}

function setNow() {
  dateStr.value = formatDateTimeLocalInput(new Date());
  error.value = '';
}

async function startEdit(lab: LabResult, e: MouseEvent) {
  const trigger = e.currentTarget as HTMLElement;
  if (formKey() !== pristine && !await askConfirm({
    message: t('entry.discard'),
    confirmLabel: t('entry.discardOk'),
    destructive: true,
  })) return;
  editTrigger = trigger;
  editingId.value = lab.id;
  dateStr.value = formatDateTimeLocalInput(timeHToDate(lab.timeH));
  valueStr.value = String(lab.concValue);
  unit.value = lab.unit;
  assay.value = lab.assay ?? '';
  note.value = lab.note ?? '';
  const b = lab.biomarkers ?? {};
  bmT.value = b.t != null ? String(b.t) : '';
  bmTUnit.value = b.tUnit ?? 'ng/dl';
  bmLh.value = b.lh != null ? String(b.lh) : '';
  bmFsh.value = b.fsh != null ? String(b.fsh) : '';
  bmShbg.value = b.shbg != null ? String(b.shbg) : '';
  bmPrl.value = b.prl != null ? String(b.prl) : '';
  bmE1.value = b.e1 != null ? String(b.e1) : '';
  bmAlt.value = b.alt != null ? String(b.alt) : '';
  bmAst.value = b.ast != null ? String(b.ast) : '';
  showBiomarkersForm.value = Object.keys(b).some((k) => k !== 'tUnit');
  error.value = '';
  pristine = formKey();
  await revealForm();
}

async function revealForm() {
  showForm.value = true;
  await nextTick();
  formArea.value?.scrollIntoView({ block: 'start' });
  valueInput.value?.focus({ preventScroll: true });
}

function cancelEdit() {
  editingId.value = null;
  valueStr.value = '';
  assay.value = '';
  note.value = '';
  resetBiomarkers();
  showBiomarkersForm.value = false;
  error.value = '';
  dateStr.value = formatDateTimeLocalInput(new Date());
  pristine = formKey();
}

async function finishEdit() {
  const trigger = editTrigger;
  cancelEdit();
  showForm.value = false;
  editTrigger = null;
  await nextTick();
  if (!trigger?.isConnected) return;
  trigger.scrollIntoView({ block: 'center' });
  trigger.focus({ preventScroll: true });
}

const conversionPreview = computed(() => {
  const v = Number(valueStr.value);
  if (!Number.isFinite(v) || v <= 0) return '';
  if (unit.value === 'pmol/l') return `≈ ${(v / PMOL_PER_PG).toFixed(1)} pg/mL`;
  return `≈ ${(v * PMOL_PER_PG).toFixed(1)} pmol/L`;
});

function collectBiomarkers(): LabBiomarkers | undefined {
  const out: LabBiomarkers = {};
  const put = (key: keyof LabBiomarkers, raw: string | number) => {
    const trimmed = String(raw).trim();
    if (!trimmed) return;
    const n = Number(trimmed);
    if (Number.isFinite(n) && n >= 0) (out as Record<string, any>)[key] = n;
  };
  put('t', bmT.value);
  if (out.t !== undefined) out.tUnit = bmTUnit.value;
  put('lh', bmLh.value);
  put('fsh', bmFsh.value);
  put('shbg', bmShbg.value);
  put('prl', bmPrl.value);
  put('e1', bmE1.value);
  put('alt', bmAlt.value);
  put('ast', bmAst.value);
  return Object.keys(out).length ? out : undefined;
}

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
  const biomarkers = collectBiomarkers();
  const base: LabResult = {
    id: editingId.value ?? `lab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timeH,
    concValue: v,
    unit: unit.value,
  };
  if (assay.value) base.assay = assay.value;
  if (note.value.trim()) base.note = note.value.trim();
  if (biomarkers) base.biomarkers = biomarkers;

  if (editingId.value) {
    const prev = props.labs.find((l) => l.id === editingId.value);
    emit('update', { ...(prev?.excluded ? { excluded: true } : {}), ...base });
    finishEdit();
  } else {
    emit('add', base);
    showForm.value = false;
    valueStr.value = '';
    assay.value = '';
    note.value = '';
    resetBiomarkers();
    showBiomarkersForm.value = false;
    dateStr.value = formatDateTimeLocalInput(new Date());
    pristine = formKey();
  }
}

async function confirmDelete(id: string) {
  const ok = await askConfirm({
    message: t('lab.confirmDelete'),
    confirmLabel: t('events.delete'),
    destructive: true,
  });
  if (!ok) return;
  if (editingId.value === id) {
    cancelEdit();
    showForm.value = false;
  }
  emit('delete', id);
}

function formatTimeSinceLastE2Dose(labTimeH: number): string {
  const evs = props.simulator.events;
  let lastH = -Infinity;
  for (const e of evs) {
    if (e.timeH <= labTimeH && e.ester !== 'CPA' && normalizeRoute(e.route) !== 'patchRemove') {
      if (e.timeH > lastH) lastH = e.timeH;
    }
  }
  if (!Number.isFinite(lastH)) return t('lab.beforeFirstDose');
  const diffH = labTimeH - lastH;
  if (diffH < 1) return t('lab.afterDoseMin', { n: Math.max(1, Math.round(diffH * 60)) });
  if (diffH < 48) return t('lab.afterDoseH', { n: diffH.toFixed(1) });
  return t('lab.afterDoseD', { n: (diffH / 24).toFixed(1) });
}

function formatBiomarkers(b?: LabBiomarkers): string {
  if (!b) return '';
  const parts: string[] = [];
  if (b.t != null) parts.push(`T ${b.t} ${b.tUnit === 'nmol/l' ? 'nmol/L' : b.tUnit === 'ng/ml' ? 'ng/mL' : 'ng/dL'}`);
  if (b.lh != null) parts.push(`LH ${b.lh}`);
  if (b.fsh != null) parts.push(`FSH ${b.fsh}`);
  if (b.shbg != null) parts.push(`SHBG ${b.shbg}`);
  if (b.prl != null) parts.push(`PRL ${b.prl}`);
  if (b.e1 != null) parts.push(`E1 ${b.e1}`);
  if (b.alt != null) parts.push(`ALT ${b.alt}`);
  if (b.ast != null) parts.push(`AST ${b.ast}`);
  return parts.join(' · ');
}

const ASSAY_LABEL: Record<LabAssay, MessageKey> = {
  lcms: 'lab.assayLcms',
  eclia: 'lab.assayEclia',
  other: 'lab.assayOther',
};

const rows = computed(() => {
  const sim = props.simulator;
  const diag = new Map(sim.getCalibration()?.diagnostics.map((d) => [d.id, d]) ?? []);
  return [...props.labs]
    .sort((a, b) => b.timeH - a.timeH)
    .map((lab) => {
      const obs = convertToPgMl(lab.concValue, lab.unit);
      const raw = sim.rawConcentrationAt(lab.timeH);
      const est = sim.calibrationAt(lab.timeH);
      const role: LabRole | null = lab.excluded ? null : (diag.get(lab.id)?.role ?? null);
      const diffScaled = (obs - raw) * scaleFactor.value;
      return {
        lab,
        obs,
        raw,
        diffStr: `${diffScaled >= 0 ? '+' : ''}${diffScaled.toFixed(1)}`,
        sinceDose: formatTimeSinceLastE2Dose(lab.timeH),
        biomarkerText: formatBiomarkers(lab.biomarkers),
        cal: est ? est.center : raw,
        ci: est ? est.ci95 : null,
        role,
      };
    });
});

const nowFactor = computed(() => props.simulator.calibrationFactorAt(nowMs.value / 3600000));
const isActive = computed(() => props.calibration.enabled && props.simulator.getCalibration() !== null);
const summary = computed(() => props.simulator.getCalibration()?.summary() ?? null);
const activeLabCount = computed(() => props.labs.filter((l) => !l.excluded).length);

const MODEL_META: Record<CalibrationModel, { icon: any; label: string; desc: MessageKey }> = {
  ekf: { icon: Cpu, label: 'EKF', desc: 'lab.ekfHint' },
  'ou-kalman': { icon: Waves, label: 'OU-Kalman', desc: 'lab.ouHint' },
  'hybrid-mipd': { icon: Sparkles, label: 'Hybrid-MIPD', desc: 'lab.mipdHint' },
};

const ROLE_LABEL: Record<LabRole, MessageKey> = {
  baseline: 'lab.baseline',
  fit: 'lab.used',
  outlier: 'lab.outlier',
  skipped: 'lab.skipped',
};
const ROLE_DESC: Partial<Record<LabRole, MessageKey>> = {
  baseline: 'lab.baselineTitle',
  outlier: 'lab.outlierTitle',
  skipped: 'lab.skippedHint',
};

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
    <div class="flex flex-wrap items-center justify-between gap-2 p-3.5 sm:p-5">
      <span class="flex items-center gap-2 min-w-0">
        <span class="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
          <FlaskConical class="w-4 h-4" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <h2 id="labs-table-heading" class="block text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('lab.title') }}</h2>
          <span class="block text-xs text-slate-500 dark:text-slate-400">
            {{ labs.length === 0
              ? t('lab.subtitle')
              : !calibration.enabled
                ? t('lab.disabled', { n: labs.length })
                : isActive
                  ? t('lab.modelSummary', { m: MODEL_META[calibration.model].label, n: activeLabCount, f: nowFactor.toFixed(2) })
                  : t('lab.needsTest', { n: activeLabCount }) }}
          </span>
        </span>
      </span>
      <div v-if="labs.length > 0" class="flex flex-wrap items-center gap-2">
        <button
          v-if="activeLabCount > 0 && simulator.events.length > 0"
          type="button"
          @click="showCompare = !showCompare"
          :aria-expanded="showCompare"
          class="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-xl text-xs font-semibold border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500"
          :class="showCompare
            ? 'bg-violet-50 border-violet-400 text-violet-700 dark:bg-violet-950/50 dark:border-violet-700 dark:text-violet-200'
            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'"
        >
          <BarChart3 class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('lab.compareModels') }}
        </button>
        <button
          v-if="!formOpen"
          type="button"
          @click="revealForm"
          class="inline-flex items-center gap-1 min-h-9 px-3 rounded-xl text-xs font-semibold bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
        >
          <Plus class="w-4 h-4" aria-hidden="true" /> {{ t('lab.record') }}
        </button>
      </div>
    </div>

    <div class="px-3.5 sm:px-5 pb-4 sm:pb-5 space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
      <LabComparisonChart
        v-if="showCompare"
        :events="simulator.events"
        :labs="labs"
        :mode="calibration.mode"
        :dark-mode="darkMode"
      />
      <!-- Add / Edit lab form -->
      <div v-show="formOpen" ref="formArea" class="space-y-4 scroll-mt-20">
      <div
        v-if="editingId"
        class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-pink-50 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-900 text-xs text-pink-800 dark:text-pink-200"
      >
        <span class="font-semibold">{{ t('lab.editingBanner') }}</span>
        <button type="button" class="underline font-semibold" @click="finishEdit">{{ t('events.cancel') }}</button>
      </div>

      <form class="space-y-2.5" @submit.prevent="submit">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_9rem_11rem] gap-2 items-end">
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-2">
              <label for="lab-date" class="text-xs font-semibold text-slate-500 dark:text-slate-400">{{ t('lab.time') }}</label>
              <button type="button" class="text-xs font-semibold text-pink-600 dark:text-pink-400 hover:underline" @click="setNow">{{ t('entry.now') }}</button>
            </div>
            <input
              id="lab-date"
              v-model="dateStr"
              type="datetime-local"
              class="w-full min-h-11 px-2.5 py-2 text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>

          <label class="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            {{ t('lab.concentration') }}
            <input
              ref="valueInput"
              v-model="valueStr"
              type="number"
              step="any"
              min="0.01"
              required
              inputmode="decimal"
              placeholder="150"
              :aria-invalid="Boolean(error)"
              :aria-describedby="error ? 'lab-form-error' : undefined"
              @input="error = ''"
              class="mt-1 w-full min-h-11 px-2.5 py-2 text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500 tabular-nums"
            />
          </label>

          <ChoiceGroup v-model="unit" :label="t('lab.unit')" :options="['pg/ml', 'pmol/l'] as const" :display="u => u === 'pg/ml' ? 'pg/mL' : 'pmol/L'" />
        </div>

        <p v-if="conversionPreview" class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ conversionPreview }}</p>

        <!-- Assay, note & collapsible biomarkers -->
        <div class="grid gap-2 lg:grid-cols-2">
          <ChoiceGroup v-model="assay" :label="t('lab.assay')" :options="['', 'lcms', 'eclia', 'other'] as const"
            :display="a => t(a === 'lcms' ? 'lab.assayLcms' : a === 'eclia' ? 'lab.assayEclia' : a === 'other' ? 'lab.assayOther' : 'lab.assayUnspecified')" />
          <label class="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            {{ t('entry.noteLabel') }}
            <input
              v-model="note"
              type="text"
              :placeholder="t('lab.notePlaceholder')"
              class="mt-1 w-full min-h-10 px-2.5 py-1.5 text-base sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        <details
          :open="showBiomarkersForm"
          @toggle="showBiomarkersForm = ($event.target as HTMLDetailsElement).open"
          class="disclosure-card rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 overflow-hidden"
        >
          <summary
            class="w-full flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-10 px-3 py-2 hover:bg-slate-100/60 dark:hover:bg-slate-800/60 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-pink-500"
          >
            <span>{{ t('lab.biomarkersTitle') }}</span>
            <ChevronDown class="disclosure-chevron w-4 h-4 text-slate-400" aria-hidden="true" />
          </summary>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 px-3 pb-3 pt-1 text-xs">
            <div class="col-span-2">
              <label for="lab-bm-t" class="block">T</label>
              <div class="grid md:grid-cols-[1fr_auto] items-stretch gap-1 mt-0.5">
                <input id="lab-bm-t" v-model="bmT" type="number" min="0" step="any" inputmode="decimal" class="w-full min-w-0 min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-base sm:text-xs tabular-nums" />
                <ChoiceGroup v-model="bmTUnit" :label="'T · ' + t('lab.unit')" hide-label :options="['ng/dl', 'nmol/l', 'ng/ml'] as const"
                  :display="u => u === 'ng/dl' ? 'ng/dL' : u === 'nmol/l' ? 'nmol/L' : 'ng/mL'" />
              </div>
            </div>
            <label class="text-slate-500 dark:text-slate-400">LH (mIU/mL)<input v-model="bmLh" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
            <label class="text-slate-500 dark:text-slate-400">FSH (mIU/mL)<input v-model="bmFsh" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
            <label class="text-slate-500 dark:text-slate-400">SHBG (nmol/L)<input v-model="bmShbg" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
            <label class="text-slate-500 dark:text-slate-400">PRL (ng/mL)<input v-model="bmPrl" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
            <label class="text-slate-500 dark:text-slate-400">E1 (pg/mL)<input v-model="bmE1" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
            <label class="text-slate-500 dark:text-slate-400">ALT (U/L)<input v-model="bmAlt" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
            <label class="text-slate-500 dark:text-slate-400">AST (U/L)<input v-model="bmAst" type="number" min="0" step="any" inputmode="decimal" class="mt-0.5 w-full min-h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums" /></label>
          </div>
        </details>
        <div class="flex justify-end gap-1.5">
          <button
            v-if="editingId || labs.length > 0"
            type="button"
            @click="editingId ? finishEdit() : (showForm = false)"
            :aria-label="t(editingId ? 'events.cancel' : 'entry.close')"
            class="min-h-11 min-w-11 grid place-items-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X class="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="submit"
            class="flex-1 sm:flex-none flex items-center justify-center gap-1 min-h-11 px-4 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors"
          >
            <Check v-if="editingId" class="w-4 h-4" aria-hidden="true" />
            <Plus v-else class="w-4 h-4" aria-hidden="true" />
            {{ t(editingId ? 'entry.editSave' : 'lab.add') }}
          </button>
        </div>
        <p v-if="error" id="lab-form-error" role="alert" class="text-xs text-rose-600 dark:text-rose-400">{{ error }}</p>
      </form>
      </div>

      <!-- List -->
      <template v-if="rows.length">
        <!-- Mobile Card Stream View (< sm) -->
        <div class="sm:hidden space-y-2.5">
          <div
            v-for="r in rows.slice(0, visibleCount)"
            :key="r.lab.id"
            class="p-3 rounded-xl border space-y-2"
            :class="r.lab.excluded
              ? 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/20 opacity-75'
              : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40'"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="text-xs font-semibold text-slate-800 dark:text-slate-100 tabular-nums flex items-center gap-1.5 flex-wrap">
                  <span>{{ formatTimeH(r.lab.timeH) }}</span>
                  <span v-if="r.lab.assay" class="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-xs font-semibold">{{ t(ASSAY_LABEL[r.lab.assay]) }}</span>
                </div>
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ r.sinceDose }}</div>
              </div>
              <div class="flex items-center gap-0.5 shrink-0">
                <button type="button" class="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:text-amber-600 dark:text-slate-400 dark:hover:text-amber-400 hover:bg-slate-200/60 dark:hover:bg-slate-700" :title="t(r.lab.excluded ? 'lab.include' : 'lab.exclude')" :aria-label="t(r.lab.excluded ? 'lab.include' : 'lab.exclude')" @click="emit('toggleExclude', r.lab.id)">
                  <Eye v-if="r.lab.excluded" class="w-4 h-4" aria-hidden="true" />
                  <EyeOff v-else class="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" class="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-700" :title="t('events.edit')" :aria-label="t('events.edit')" @click="startEdit(r.lab, $event)">
                  <Edit2 class="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" class="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40" :title="t('events.delete')" :aria-label="t('events.delete')" @click="confirmDelete(r.lab.id)">
                  <Trash2 class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-xs tabular-nums">
              <div>
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('lab.measured') }}</div>
                <div class="font-bold text-rose-600 dark:text-rose-400">{{ r.lab.concValue }} {{ r.lab.unit === 'pg/ml' ? 'pg/mL' : 'pmol/L' }}</div>
                <div class="text-xs text-slate-400">≈ {{ formatE2(r.obs) }} {{ unitLabel }}</div>
              </div>
              <div>
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('lab.predicted') }}</div>
                <div class="font-semibold text-slate-700 dark:text-slate-200">{{ formatE2(r.raw) }}</div>
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('lab.diff') }} {{ r.diffStr }}</div>
              </div>
              <div>
                <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('lab.adjusted') }}</div>
                <template v-if="r.lab.excluded">
                  <div class="font-semibold text-slate-500">{{ t('lab.excludedShort') }}</div>
                </template>
                <template v-else-if="isActive">
                  <div class="font-semibold text-slate-700 dark:text-slate-200">{{ formatE2(r.cal) }}</div>
                  <div v-if="r.ci" class="text-xs text-slate-400">{{ formatE2(r.ci[0], 0) }}–{{ formatE2(r.ci[1], 0) }}</div>
                </template>
                <template v-else>—</template>
              </div>
            </div>

            <div v-if="r.biomarkerText" class="text-xs text-indigo-700 dark:text-indigo-300 tabular-nums">{{ r.biomarkerText }}</div>
            <p v-if="r.lab.note" class="text-xs text-slate-600 dark:text-slate-300 break-words">{{ r.lab.note }}</p>
            <div v-if="r.lab.excluded" class="text-xs text-slate-500 dark:text-slate-400">{{ t('lab.excludedHint') }}</div>
            <div v-else-if="isActive && r.role && r.role !== 'fit'" class="text-xs" :class="r.role === 'baseline' ? 'text-sky-700 dark:text-sky-400' : 'text-amber-700 dark:text-amber-400'">
              <b>{{ t(ROLE_LABEL[r.role]) }}</b><template v-if="ROLE_DESC[r.role]"> — {{ t(ROLE_DESC[r.role]!) }}</template>
            </div>
          </div>
        </div>

        <!-- Desktop Table View (>= sm) -->
        <div
          class="hidden sm:block overflow-x-auto rounded-xl"
        >
          <table class="w-full text-left text-xs border-collapse" aria-labelledby="labs-table-heading">
            <thead>
              <tr class="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                <th scope="col" class="py-2.5 px-2">{{ t('lab.time') }}</th>
                <th scope="col" class="py-2.5 px-2 text-right">{{ t('lab.measured') }}</th>
                <th scope="col" class="py-2.5 px-2 text-right">{{ t('lab.predicted') }} ({{ unitLabel }})</th>
                <th scope="col" class="py-2.5 px-2 text-right">{{ t('lab.diff') }}</th>
                <th scope="col" class="py-2.5 px-2 text-right">{{ t('lab.adjusted') }} <span class="font-normal">(95% CI)</span></th>
                <th scope="col" class="py-2.5 px-2 text-right">{{ t('events.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800/60 tabular-nums">
              <tr
                v-for="r in rows.slice(0, visibleCount)"
                :key="r.lab.id"
                :class="r.lab.excluded ? 'opacity-65 bg-slate-50/50 dark:bg-slate-800/20' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/40'"
              >
                <td class="py-2 px-2 text-slate-700 dark:text-slate-200">
                  <div class="whitespace-nowrap flex items-center gap-1.5">
                    <span>{{ formatTimeH(r.lab.timeH) }}</span>
                    <span v-if="r.lab.assay" class="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-xs font-semibold">{{ t(ASSAY_LABEL[r.lab.assay]) }}</span>
                  </div>
                  <div class="text-xs text-slate-500 dark:text-slate-400">{{ r.sinceDose }}</div>
                  <div v-if="r.biomarkerText" class="text-xs text-indigo-700 dark:text-indigo-300">{{ r.biomarkerText }}</div>
                  <div v-if="r.lab.note" class="text-xs text-slate-500 dark:text-slate-400 break-words">{{ r.lab.note }}</div>
                </td>
                <td class="py-2 px-2 text-right font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                  {{ r.lab.concValue }} {{ r.lab.unit === 'pg/ml' ? 'pg/mL' : 'pmol/L' }}
                  <span v-if="r.lab.unit !== 'pg/ml'" class="block text-xs font-normal text-slate-400">≈ {{ formatE2(r.obs) }} {{ unitLabel }}</span>
                </td>
                <td class="py-2 px-2 text-right text-slate-600 dark:text-slate-300">{{ formatE2(r.raw) }}</td>
                <td class="py-2 px-2 text-right text-slate-500 dark:text-slate-400">{{ r.diffStr }}</td>
                <td class="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                  <template v-if="r.lab.excluded">
                    <span class="text-slate-500 dark:text-slate-400">{{ t('lab.excludedShort') }}</span>
                  </template>
                  <template v-else-if="isActive">
                    {{ formatE2(r.cal) }}
                    <span v-if="r.ci" class="block text-xs text-slate-400 whitespace-nowrap">{{ formatE2(r.ci[0], 0) }}–{{ formatE2(r.ci[1], 0) }}</span>
                    <span
                      v-if="r.role && r.role !== 'fit'"
                      class="block text-xs"
                      :class="r.role === 'baseline' ? 'text-sky-700 dark:text-sky-400' : 'text-amber-700 dark:text-amber-400'"
                      :title="ROLE_DESC[r.role] ? t(ROLE_DESC[r.role]!) : undefined"
                    >{{ t(ROLE_LABEL[r.role]) }}</span>
                  </template>
                  <template v-else>—</template>
                </td>
                <td class="py-2 px-2 text-right whitespace-nowrap">
                  <div class="flex items-center justify-end gap-1">
                    <button type="button" class="w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:text-amber-600 dark:text-slate-400 dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800" :title="t(r.lab.excluded ? 'lab.include' : 'lab.exclude')" :aria-label="t(r.lab.excluded ? 'lab.include' : 'lab.exclude')" @click="emit('toggleExclude', r.lab.id)">
                      <Eye v-if="r.lab.excluded" class="w-4 h-4" aria-hidden="true" />
                      <EyeOff v-else class="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" class="w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800" :title="t('events.edit')" :aria-label="t('events.edit')" @click="startEdit(r.lab, $event)">
                      <Edit2 class="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" class="w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40" :title="t('events.delete')" :aria-label="t('events.delete')" @click="confirmDelete(r.lab.id)">
                      <Trash2 class="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <button
          v-if="rows.length > visibleCount"
          type="button"
          @click="visibleCount += PAGE_SIZE"
          class="w-full min-h-10 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
        >
          <ChevronDown class="w-4 h-4" aria-hidden="true" /> {{ t('events.showMore', { n: Math.min(PAGE_SIZE, rows.length - visibleCount) }) }}
        </button>
      </template>
      <p v-else class="text-xs text-slate-500 dark:text-slate-400 text-center py-4">{{ t('lab.empty') }}</p>

      <BiomarkerTrendChart
        v-if="labs.length >= 2"
        :labs="labs"
        :dark-mode="darkMode"
      />

      <!-- Calibration settings -->
      <div class="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 sm:p-4 space-y-3">
        <label class="flex items-center justify-between gap-3 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer min-h-9">
          <span>{{ t('lab.enable') }}</span>
          <span class="relative inline-flex items-center shrink-0">
            <input
              type="checkbox"
              role="switch"
              switch
              :checked="calibration.enabled"
              @change="setEnabled(($event.target as HTMLInputElement).checked)"
              class="sr-only peer"
            />
            <span class="w-9 h-5 bg-slate-200 rounded-full dark:bg-slate-700 peer-checked:bg-pink-600 transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pink-500"></span>
          </span>
        </label>

        <details class="disclosure-card">
          <summary class="flex items-center justify-between gap-2 min-h-10 text-xs font-semibold text-slate-700 dark:text-slate-200 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500">
            <span>{{ t('lab.advanced') }}</span>
            <span class="flex items-center gap-1.5 font-normal text-slate-500 dark:text-slate-400">
              {{ MODEL_META[calibration.model].label }}
              <ChevronDown class="disclosure-chevron w-4 h-4 text-slate-400" aria-hidden="true" />
            </span>
          </summary>
        <fieldset :disabled="!calibration.enabled" class="space-y-3 pt-2 disabled:opacity-50 min-w-0">
          <div>
            <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">{{ t('lab.model') }}</div>
            <div class="grid grid-cols-3 gap-1.5" role="radiogroup" :aria-label="t('lab.model')">
              <button
                v-for="m in CALIBRATION_MODELS"
                :key="m"
                type="button"
                role="radio"
                :aria-checked="calibration.model === m"
                @click="setModel(m)"
                class="flex items-center justify-center gap-1 min-h-10 px-2 py-1.5 text-xs rounded-lg border transition-colors min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
                :class="calibration.model === m
                  ? 'bg-pink-600 text-white border-pink-600 font-semibold'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'"
              >
                <component :is="MODEL_META[m].icon" class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="truncate">{{ MODEL_META[m].label }}</span>
              </button>
            </div>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{{ t(MODEL_META[calibration.model].desc) }}</p>
          </div>

          <div>
            <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">{{ t('lab.timeMode') }}</div>
            <div class="flex flex-wrap gap-1.5" role="radiogroup" :aria-label="t('lab.timeMode')">
              <button
                v-for="m in (['causal', 'retrospective'] as const)"
                :key="m"
                type="button"
                role="radio"
                :aria-checked="calibration.mode === m"
                @click="setMode(m)"
                class="min-h-9 px-3 py-1 text-xs rounded-lg border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
                :class="calibration.mode === m
                  ? 'bg-pink-600 text-white border-pink-600 font-semibold'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'"
              >
                {{ m === 'causal' ? t('lab.causal') : t('lab.retrospective') }}
              </button>
            </div>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {{ calibration.mode === 'causal' ? t('lab.causalHint') : t('lab.retrospectiveHint') }}
              {{ t('lab.baselineHint') }}
            </p>
          </div>

          <!-- Model summary -->
          <div v-if="isActive && summary" class="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <template v-if="summary.model === 'ekf'">
              <div class="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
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
              <div class="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                <span v-for="(lbl, i) in scaleLabels" :key="lbl" :title="t('lab.gain', { g: pct(summary.informationGain[i]) })">
                  {{ t(lbl) }} <b>×{{ summary.scales[i].toFixed(2) }}</b>
                  <span v-if="summary.priorDominated[i]" class="text-slate-400">({{ t('lab.insufficient') }})</span>
                  <span v-else class="text-slate-400">({{ t('lab.gain', { g: pct(summary.informationGain[i]) }) }})</span>
                </span>
              </div>
              <div class="text-slate-500 dark:text-slate-400">
                {{ t('lab.postDoseCount', { n: summary.nPostDose }) }} ·
                {{ summary.gpActive ? t('lab.gpEnabled') : t('lab.gpDisabled') }}
              </div>
            </template>
            <div v-if="summary.baseline > 0" class="text-slate-500 dark:text-slate-400">{{ t('lab.baselineValue', { b: formatE2(summary.baseline) }) }} {{ unitLabel }}</div>
          </div>
        </fieldset>
        </details>
      </div>
    </div>
  </section>
</template>
