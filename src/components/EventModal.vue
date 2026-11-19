<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue';
import { DoseEvent } from '../types';
import { normalizeRoute, findPatchRemoval, getPatchInstanceId, isScrotalEvent } from '../pk/pk_model';
import {
  formatDateTimeLocalInput,
  parseDateTimeLocalInput,
  ROUTE_LABELS,
  ESTER_LABELS,
  timeHToDate,
  dateToTimeH
} from '../utils/formatters';
import { X, Plus, Sparkles, Check } from 'lucide-vue-next';
import { t } from '../i18n';

const props = defineProps<{
  isOpen: boolean;
  editEvent?: DoseEvent | null;
  existingEvents: DoseEvent[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'save', event: DoseEvent): void;
}>();

// Lock body scroll when modal is open
watch(
  () => props.isOpen,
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

onUnmounted(() => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = '';
  }
});

// Allowed esters/compounds per administration route
const ROUTE_ALLOWED_ESTERS: Record<string, string[]> = {
  sublingual: ['E2', 'EV'],
  oral: ['E2', 'EV', 'CPA'],
  patchApply: ['E2'],
  patchRemove: ['E2'],
  gel: ['E2'],
  injection: ['EV', 'EB', 'EC', 'EN', 'EU'],
};

const STRICT_E2_ONLY_ROUTES = new Set(['gel', 'patchApply', 'patchRemove']);

function getAllowedEsterKeys(routeVal: string, editEv?: DoseEvent | null): string[] {
  const base = ROUTE_ALLOWED_ESTERS[routeVal];
  if (!base) {
    return Object.keys(ESTER_LABELS);
  }
  if (
    !STRICT_E2_ONLY_ROUTES.has(routeVal) &&
    editEv &&
    editEv.route === routeVal &&
    editEv.ester &&
    ESTER_LABELS[editEv.ester] &&
    !base.includes(editEv.ester)
  ) {
    return [...base, editEv.ester];
  }
  return base;
}

function getDefaultEsterForRoute(routeVal: string): string {
  const allowed = ROUTE_ALLOWED_ESTERS[routeVal];
  if (!allowed || allowed.length === 0) return 'E2';
  if (allowed.includes('EV') && (routeVal === 'sublingual' || routeVal === 'oral' || routeVal === 'injection')) {
    return 'EV';
  }
  return allowed[0];
}

// Form states
const route = ref<string>('sublingual');
const ester = ref<string>('EV');
const doseMG = ref<number>(1.0);
const weightKG = ref<number>(60.0);
const dateTimeStr = ref<string>('');
const formError = ref<string>('');

const availableEsters = computed(() => {
  const keys = getAllowedEsterKeys(route.value, props.editEvent);
  return keys
    .filter((k) => Boolean(ESTER_LABELS[k]))
    .map((k) => ({ key: k, info: ESTER_LABELS[k] }));
});

watch(route, (newRoute) => {
  formError.value = '';
  const allowed = getAllowedEsterKeys(newRoute, props.editEvent);
  if (!allowed.includes(ester.value)) {
    const nextEster = getDefaultEsterForRoute(newRoute);
    ester.value = nextEster;
    if (newRoute !== 'patchApply' && newRoute !== 'patchRemove') {
      doseMG.value = ESTER_LABELS[nextEster]?.defaultDose ?? doseMG.value;
    }
  }
});

// Extras
const releaseRateUGPerDay = ref<number>(50);
const patchRemovalFor = ref<string>('');
const sublingualTier = ref<number>(2); // 0: quick, 1: casual, 2: standard (10min), 3: strict (15min)
const gelAreaCm2 = ref<number>(750);
const gelSite = ref<number>(0); // 0: arm, 1: thigh, 2: scrotal

// Presets list
const presets = computed(() => [
  { name: t('舌下含服 1mg EV (10分钟)'), route: 'sublingual', ester: 'EV', dose: 1.0, tier: 2 },
  { name: t('舌下含服 0.5mg EV (10分钟)'), route: 'sublingual', ester: 'EV', dose: 0.5, tier: 2 },
  { name: t('口服 2mg EV 补佳乐'), route: 'oral', ester: 'EV', dose: 2.0 },
  { name: t('CPA 12.5mg (1/4片色普龙)'), route: 'oral', ester: 'CPA', dose: 12.5 },
  { name: t('透皮贴片 50µg/日 贴上'), route: 'patchApply', ester: 'E2', dose: 0, rate: 50 },
  { name: t('透皮贴片 撕下'), route: 'patchRemove', ester: 'E2', dose: 0 },
  { name: t('经皮凝胶 1.5mg (手臂 2泵/卡尺)'), route: 'gel', ester: 'E2', dose: 1.5, area: 750, site: 0 },
  { name: t('阴囊凝胶 0.5mg (4x 高效吸收)'), route: 'gel', ester: 'E2', dose: 0.5, area: 50, site: 2 },
  { name: t('戊酸雌二醇注射 5mg (EV)'), route: 'injection', ester: 'EV', dose: 5.0 },
  { name: t('环戊丙酸注射 5mg (EC)'), route: 'injection', ester: 'EC', dose: 5.0 },
]);

function applyPreset(p: (typeof presets.value)[number]) {
  route.value = p.route;
  ester.value = p.ester;
  doseMG.value = p.dose;
  if (p.rate) releaseRateUGPerDay.value = p.rate;
  if (p.tier !== undefined) sublingualTier.value = p.tier;
  if (p.area) gelAreaCm2.value = p.area;
  if (p.site !== undefined) gelSite.value = p.site;
}

// Active patches that can be removed
const availableActivePatches = computed(() => {
  const applied = props.existingEvents.filter(e => normalizeRoute(e.route) === 'patchApply');
  return applied.filter((p) => {
    const rem = findPatchRemoval(p, props.existingEvents);
    return !rem || (props.editEvent && rem.id === props.editEvent.id);
  });
});

// Sync from props
watch(
  () => [props.isOpen, props.editEvent],
  () => {
    if (!props.isOpen) return;
    formError.value = '';

    if (props.editEvent) {
      const ev = props.editEvent;
      const normR = normalizeRoute(ev.route);
      route.value = ROUTE_LABELS[normR] ? normR : ev.route;
      const allowed = getAllowedEsterKeys(route.value, ev);
      ester.value = allowed.includes(ev.ester) ? ev.ester : getDefaultEsterForRoute(route.value);
      doseMG.value = ev.doseMG;
      weightKG.value = ev.weightKG || 60;
      dateTimeStr.value = formatDateTimeLocalInput(timeHToDate(ev.timeH));
      releaseRateUGPerDay.value = Number(ev.extras?.releaseRateUGPerDay || 50);
      patchRemovalFor.value = String(ev.extras?.patchRemovalFor || '');
      sublingualTier.value = Number(ev.extras?.sublingualTier ?? 2);
      gelSite.value = Number(ev.extras?.gelSite ?? (isScrotalEvent(ev) ? 2 : 0));
      gelAreaCm2.value = Number(ev.extras?.areaCm2 ?? ev.extras?.areaCM2 ?? (gelSite.value === 2 ? 50 : 750));
    } else {
      // Default new event:
      // Weight from last event if available
      const lastWeight = props.existingEvents.length > 0 
        ? props.existingEvents[props.existingEvents.length - 1].weightKG 
        : 60.0;
      weightKG.value = lastWeight || 60.0;

      // Default time: now
      dateTimeStr.value = formatDateTimeLocalInput(new Date());
      route.value = 'sublingual';
      ester.value = 'EV';
      doseMG.value = 1.0;
      releaseRateUGPerDay.value = 50;
      const firstActive = availableActivePatches.value[0];
      patchRemovalFor.value = firstActive ? getPatchInstanceId(firstActive) : '';
      sublingualTier.value = 2;
      gelSite.value = 0;
      gelAreaCm2.value = 750;
    }
  },
  { immediate: true }
);

function onGelSiteChange() {
  if (gelSite.value === 2) {
    gelAreaCm2.value = 50;
  } else {
    gelAreaCm2.value = 750;
  }
}

function handleSubmit() {
  formError.value = '';
  if (!dateTimeStr.value) {
    formError.value = t('请选择有效的用药时间');
    return;
  }
  const timeH = parseDateTimeLocalInput(dateTimeStr.value);
  if (!Number.isFinite(timeH)) {
    formError.value = t('用药时间格式无效，请重新选择');
    return;
  }

  const w = Number(weightKG.value);
  if (!Number.isFinite(w) || w < 20 || w > 300) {
    formError.value = t('请输入有效的体重 (20 ~ 300 kg)');
    return;
  }

  if (route.value === 'patchApply') {
    const rate = Number(releaseRateUGPerDay.value);
    if (!Number.isFinite(rate) || rate <= 0) {
      formError.value = t('请输入大于 0 的贴片每日释放量 (µg/day)');
      return;
    }
  } else if (route.value !== 'patchRemove') {
    const dose = Number(doseMG.value);
    if (!Number.isFinite(dose) || dose <= 0) {
      formError.value = t('请输入大于 0 的给药剂量 (mg)');
      return;
    }
  }

  if (route.value === 'gel') {
    const area = Number(gelAreaCm2.value);
    if (!Number.isFinite(area) || area <= 0) {
      formError.value = t('请输入大于 0 的涂抹面积 (cm²)');
      return;
    }
  }

  const id = props.editEvent ? props.editEvent.id : `dose_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const extras: Record<string, any> = {};
  if (route.value === 'patchApply') {
    extras.releaseRateUGPerDay = Number(releaseRateUGPerDay.value);
    extras.patchInstanceId = props.editEvent?.extras?.patchInstanceId ?? id;
  } else if (route.value === 'patchRemove') {
    if (patchRemovalFor.value) {
      extras.patchRemovalFor = patchRemovalFor.value;
    }
  } else if (route.value === 'sublingual') {
    extras.sublingualTier = sublingualTier.value;
  } else if (route.value === 'gel') {
    extras.areaCm2 = Number(gelAreaCm2.value);
    extras.gelSite = gelSite.value;
  }

  const allowed = getAllowedEsterKeys(route.value, props.editEvent);
  const finalEster = allowed.includes(ester.value) ? ester.value : getDefaultEsterForRoute(route.value);

  const finalEvent: DoseEvent = {
    id,
    route: route.value,
    ester: finalEster,
    timeH,
    doseMG: route.value === 'patchApply' || route.value === 'patchRemove' ? 0.0 : Number(doseMG.value),
    weightKG: w,
    extras,
  };

  emit('save', finalEvent);
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      @click.self="emit('close')"
    >
      <div class="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-lg max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
        <!-- Modal Header -->
        <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <div class="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300">
              <Plus class="w-4 h-4" />
            </div>
            <div>
              <h3 class="text-base font-bold text-slate-900 dark:text-slate-100">
                {{ editEvent ? t('编辑用药记录') : t('新增用药记录') }}
              </h3>
              <p class="text-xs text-slate-500">{{ t('输入临床用药参数并更新药代动力学模拟') }}</p>
            </div>
          </div>
          <button
            @click="emit('close')"
            class="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Modal Body -->
        <div class="p-4 sm:p-6 overflow-y-auto space-y-4 overscroll-contain">
          <!-- Preset Shortcuts (Horizontal scrollable to save mobile screen height) -->
          <div v-if="!editEvent">
            <label class="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1">
              <Sparkles class="w-3.5 h-3.5 text-pink-500" /> {{ t('常用方案快捷填充 (左右滑动选择)') }}
            </label>
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 -mx-1 px-1">
              <button
                v-for="p in presets"
                :key="p.name"
                type="button"
                @click="applyPreset(p)"
                class="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:border-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950/40 text-slate-600 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                {{ p.name }}
              </button>
            </div>
          </div>

          <!-- Form Grid -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <!-- Route -->
            <div>
              <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">{{ t('给药途径 (Route)') }}</label>
              <select
                v-model="route"
                class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option value="sublingual">{{ t('舌下含服 (Sublingual)') }}</option>
                <option value="oral">{{ t('口服吞服 (Oral)') }}</option>
                <option value="patchApply">{{ t('透皮贴剂贴上 (Patch Apply)') }}</option>
                <option value="patchRemove">{{ t('透皮贴剂撕下 (Patch Remove)') }}</option>
                <option value="gel">{{ t('经皮凝胶 (Transdermal Gel)') }}</option>
                <option value="injection">{{ t('肌注 / 皮下注射 (Injection)') }}</option>
              </select>
            </div>

            <!-- Ester / Drug -->
            <div>
              <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">{{ t('药物化合物 (Compound / Ester)') }}</label>
              <select
                v-model="ester"
                :disabled="availableEsters.length <= 1"
                class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:opacity-70 disabled:cursor-not-allowed disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
              >
                <option v-for="item in availableEsters" :key="item.key" :value="item.key">
                  {{ item.key }} - {{ item.info.full }}
                </option>
              </select>
              <p
                v-if="route === 'gel' || route === 'patchApply' || route === 'patchRemove'"
                class="text-[11px] text-slate-400 mt-1"
              >
                {{ t('凝胶与贴片制剂仅含 17β-雌二醇 (E2)') }}
              </p>
            </div>
          </div>

          <!-- Dose or Release Rate -->
          <div v-if="route !== 'patchApply' && route !== 'patchRemove'">
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {{ t('给药剂量 (mg)') }}
            </label>
            <div class="relative">
              <input
                type="number"
                step="0.05"
                min="0"
                v-model.number="doseMG"
                class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
                required
              />
              <span class="absolute right-3 top-2.5 text-xs text-slate-400">mg</span>
            </div>
          </div>

          <!-- Patch Apply Release Rate -->
          <div v-if="route === 'patchApply'">
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {{ t('贴片额定每日释放量 (µg/day)') }}
            </label>
            <div class="relative">
              <input
                type="number"
                step="1"
                min="1"
                v-model.number="releaseRateUGPerDay"
                class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
                :placeholder="t('例如 50')"
              />
              <span class="absolute right-3 top-2.5 text-xs text-slate-400">µg/day</span>
            </div>
            <p class="text-[11px] text-slate-400 mt-1">{{ t('例如常见贴剂：50µg/日 或 100µg/日') }}</p>
          </div>

          <!-- Patch Remove Target Selection -->
          <div v-if="route === 'patchRemove'">
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {{ t('撕下的贴片对应记录 (Target Patch)') }}
            </label>
            <select
              v-model="patchRemovalFor"
              class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            >
              <option value="">{{ t('自动关联最近贴上的贴片') }}</option>
              <option v-for="p in availableActivePatches" :key="p.id" :value="getPatchInstanceId(p)">
                {{ t('贴片ID: {id}... ({rate}µg/d)', { id: getPatchInstanceId(p).slice(0, 10), rate: p.extras?.releaseRateUGPerDay || 50 }) }}
              </option>
            </select>
          </div>

          <!-- Sublingual Tier -->
          <div v-if="route === 'sublingual'">
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {{ t('舌下含服保持时间 / 吸收档位') }}
            </label>
            <select
              v-model.number="sublingualTier"
              class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            >
              <option :value="0">{{ t('快速含服 (~2 min, 多数咽下, θ=0.005)') }}</option>
              <option :value="1">{{ t('随性含服 (~5 min, θ=0.015)') }}</option>
              <option :value="2">{{ t('标准含服 (~10 min, 推荐标准, θ=0.038)') }}</option>
              <option :value="3">{{ t('严格含服 (~15-20 min, 吸收充分, θ=0.065)') }}</option>
            </select>
          </div>

          <!-- Gel Options (Site & Area) -->
          <div v-if="route === 'gel'" class="space-y-3">
            <div>
              <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {{ t('涂抹部位 (Application Site)') }}
              </label>
              <select
                v-model.number="gelSite"
                @change="onGelSiteChange"
                class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option :value="0">{{ t('手臂 / 肩膀 (常规吸收，基准 6.0%)') }}</option>
                <option :value="1">{{ t('大腿内侧 (常规吸收，基准 6.0%)') }}</option>
                <option :value="2">{{ t('阴囊 / 隐私部位 (薄角质层，4x 高效吸收，基准 24.0%)') }}</option>
              </select>
            </div>

            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {{ t('涂抹面积 (cm²)') }}
                </label>
                <span v-if="gelSite === 2" class="text-[11px] text-amber-500 font-medium">
                  {{ t('阴囊默认参考面积: 50 cm²') }}
                </span>
                <span v-else class="text-[11px] text-slate-400">
                  {{ t('四肢默认参考面积: 750 cm²') }}
                </span>
              </div>
              <input
                type="number"
                v-model.number="gelAreaCm2"
                class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
                :placeholder="gelSite === 2 ? '50 cm²' : '750 cm²'"
              />
            </div>
          </div>

          <!-- Date & Time + Weight -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div class="min-w-0">
              <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">{{ t('用药时间') }}</label>
              <input
                type="datetime-local"
                v-model="dateTimeStr"
                class="w-full max-w-full min-w-0 px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
                required
              />
            </div>

            <div class="min-w-0">
              <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">{{ t('体重 (kg)') }}</label>
              <div class="relative">
                <input
                  type="number"
                  step="0.5"
                  min="30"
                  max="200"
                  v-model.number="weightKG"
                  class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
                  required
                />
                <span class="absolute right-3 top-2.5 text-xs text-slate-400">kg</span>
              </div>
            </div>
          </div>

          <!-- Validation Error -->
          <div
            v-if="formError"
            class="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-400 font-medium"
          >
            {{ formError }}
          </div>
        </div>

        <!-- Modal Footer -->
        <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
          <button
            type="button"
            @click="emit('close')"
            class="px-4 py-2 text-sm font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {{ t('取消') }}
          </button>
          <button
            type="button"
            @click="handleSubmit"
            class="flex items-center gap-1.5 px-5 py-2 text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
          >
            <Check class="w-4 h-4" /> {{ t('保存记录') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
