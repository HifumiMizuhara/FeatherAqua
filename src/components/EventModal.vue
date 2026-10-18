<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { DoseEvent } from '../types';
import {
  formatDateTimeLocalInput,
  parseDateTimeLocalInput,
  ROUTE_LABELS,
  ESTER_LABELS,
  timeHToDate,
  dateToTimeH
} from '../utils/formatters';
import { X, Plus, Sparkles, Check } from 'lucide-vue-next';

const props = defineProps<{
  isOpen: boolean;
  editEvent?: DoseEvent | null;
  existingEvents: DoseEvent[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'save', event: DoseEvent): void;
}>();

// Form states
const route = ref<string>('sublingual');
const ester = ref<string>('EV');
const doseMG = ref<number>(1.0);
const weightKG = ref<number>(60.0);
const dateTimeStr = ref<string>('');

// Extras
const releaseRateUGPerDay = ref<number>(50);
const patchRemovalFor = ref<string>('');
const sublingualTier = ref<number>(2); // 0: quick, 1: casual, 2: standard (10min), 3: strict (15min)
const gelAreaCm2 = ref<number>(750);

// Presets list
const presets = [
  { name: '舌下含服 1mg EV (10分钟)', route: 'sublingual', ester: 'EV', dose: 1.0, tier: 2 },
  { name: '舌下含服 0.5mg EV (10分钟)', route: 'sublingual', ester: 'EV', dose: 0.5, tier: 2 },
  { name: '口服 2mg EV 补佳乐', route: 'oral', ester: 'EV', dose: 2.0 },
  { name: 'CPA 12.5mg (1/4片色普龙)', route: 'oral', ester: 'CPA', dose: 12.5 },
  { name: '透皮贴片 50µg/日 贴上', route: 'patchApply', ester: 'E2', dose: 0, rate: 50 },
  { name: '透皮贴片 撕下', route: 'patchRemove', ester: 'E2', dose: 0 },
  { name: '经皮凝胶 1.5mg (2泵)', route: 'gel', ester: 'E2', dose: 1.5, area: 750 },
  { name: '戊酸雌二醇注射 5mg (EV)', route: 'injection', ester: 'EV', dose: 5.0 },
  { name: '环戊丙酸注射 5mg (EC)', route: 'injection', ester: 'EC', dose: 5.0 },
];

function applyPreset(p: typeof presets[0]) {
  route.value = p.route;
  ester.value = p.ester;
  doseMG.value = p.dose;
  if (p.rate) releaseRateUGPerDay.value = p.rate;
  if (p.tier !== undefined) sublingualTier.value = p.tier;
  if (p.area) gelAreaCm2.value = p.area;
}

// Active patches that can be removed
const availableActivePatches = computed(() => {
  const applied = props.existingEvents.filter(e => e.route === 'patchApply');
  const removedIds = new Set(
    props.existingEvents
      .filter(e => e.route === 'patchRemove' && e.extras?.patchRemovalFor)
      .map(e => e.extras!.patchRemovalFor)
  );
  return applied.filter(p => !removedIds.has(p.id) || (props.editEvent && props.editEvent.extras?.patchRemovalFor === p.id));
});

// Sync from props
watch(
  () => [props.isOpen, props.editEvent],
  () => {
    if (!props.isOpen) return;

    if (props.editEvent) {
      const ev = props.editEvent;
      route.value = ev.route;
      ester.value = ev.ester;
      doseMG.value = ev.doseMG;
      weightKG.value = ev.weightKG || 60;
      dateTimeStr.value = formatDateTimeLocalInput(timeHToDate(ev.timeH));
      releaseRateUGPerDay.value = Number(ev.extras?.releaseRateUGPerDay || 50);
      patchRemovalFor.value = String(ev.extras?.patchRemovalFor || '');
      sublingualTier.value = Number(ev.extras?.sublingualTier ?? 2);
      gelAreaCm2.value = Number(ev.extras?.areaCm2 || 750);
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
      patchRemovalFor.value = availableActivePatches.value[0]?.id || '';
      sublingualTier.value = 2;
      gelAreaCm2.value = 750;
    }
  },
  { immediate: true }
);

function handleSubmit() {
  const timeH = parseDateTimeLocalInput(dateTimeStr.value);
  const id = props.editEvent ? props.editEvent.id : `dose_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const extras: Record<string, any> = {};
  if (route.value === 'patchApply') {
    extras.releaseRateUGPerDay = releaseRateUGPerDay.value;
    extras.patchInstanceId = id;
  } else if (route.value === 'patchRemove') {
    if (patchRemovalFor.value) {
      extras.patchRemovalFor = patchRemovalFor.value;
    }
  } else if (route.value === 'sublingual') {
    extras.sublingualTier = sublingualTier.value;
  } else if (route.value === 'gel') {
    extras.areaCm2 = gelAreaCm2.value;
  }

  const finalEvent: DoseEvent = {
    id,
    route: route.value,
    ester: ester.value,
    timeH,
    doseMG: route.value === 'patchApply' || route.value === 'patchRemove' ? 0.0 : Number(doseMG.value),
    weightKG: Number(weightKG.value),
    extras,
  };

  emit('save', finalEvent);
}
</script>

<template>
  <div v-if="isOpen" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
    <div class="bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-lg max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden">
      <!-- Modal Header -->
      <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/50 flex items-center justify-center text-pink-600 dark:text-pink-300">
            <Plus class="w-4 h-4" />
          </div>
          <div>
            <h3 class="text-base font-bold text-slate-900 dark:text-slate-100">
              {{ editEvent ? '编辑用药记录' : '新增用药记录' }}
            </h3>
            <p class="text-xs text-slate-500">输入临床用药参数并更新药代动力学模拟</p>
          </div>
        </div>
        <button
          @click="emit('close')"
          class="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X class="w-5 h-5" />
        </button>
      </div>

      <!-- Modal Body -->
      <div class="p-4 sm:p-6 overflow-y-auto space-y-4">
        <!-- Preset Shortcuts -->
        <div v-if="!editEvent">
          <label class="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1">
            <Sparkles class="w-3.5 h-3.5 text-pink-500" /> 常用方案快捷填充
          </label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="p in presets"
              :key="p.name"
              type="button"
              @click="applyPreset(p)"
              class="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:border-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950/40 text-slate-600 dark:text-slate-300 transition-colors"
            >
              {{ p.name }}
            </button>
          </div>
        </div>

        <!-- Form Grid -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <!-- Route -->
          <div>
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">给药途径 (Route)</label>
            <select
              v-model="route"
              class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            >
              <option value="sublingual">舌下含服 (Sublingual)</option>
              <option value="oral">口服吞服 (Oral)</option>
              <option value="patchApply">透皮贴剂贴上 (Patch Apply)</option>
              <option value="patchRemove">透皮贴剂撕下 (Patch Remove)</option>
              <option value="gel">经皮凝胶 (Transdermal Gel)</option>
              <option value="injection">肌注 / 皮下注射 (Injection)</option>
            </select>
          </div>

          <!-- Ester / Drug -->
          <div>
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">药物化合物 (Compound / Ester)</label>
            <select
              v-model="ester"
              class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            >
              <option v-for="(info, key) in ESTER_LABELS" :key="key" :value="key">
                {{ key }} - {{ info.full }}
              </option>
            </select>
          </div>
        </div>

        <!-- Dose or Release Rate -->
        <div v-if="route !== 'patchApply' && route !== 'patchRemove'">
          <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            给药剂量 (mg)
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
            贴片额定每日释放量 (µg/day)
          </label>
          <div class="relative">
            <input
              type="number"
              step="1"
              min="1"
              v-model.number="releaseRateUGPerDay"
              class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
              placeholder="例如 50"
            />
            <span class="absolute right-3 top-2.5 text-xs text-slate-400">µg/day</span>
          </div>
          <p class="text-[11px] text-slate-400 mt-1">例如常见贴剂：50µg/日 或 100µg/日</p>
        </div>

        <!-- Patch Remove Target Selection -->
        <div v-if="route === 'patchRemove'">
          <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            撕下的贴片对应记录 (Target Patch)
          </label>
          <select
            v-model="patchRemovalFor"
            class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
          >
            <option value="">自动关联最近贴上的贴片</option>
            <option v-for="p in availableActivePatches" :key="p.id" :value="p.id">
              贴片ID: {{ p.id.slice(0, 10) }}... ({{ p.extras?.releaseRateUGPerDay || 50 }}µg/d)
            </option>
          </select>
        </div>

        <!-- Sublingual Tier -->
        <div v-if="route === 'sublingual'">
          <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            舌下含服保持时间 / 吸收档位
          </label>
          <select
            v-model.number="sublingualTier"
            class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
          >
            <option :value="0">快速含服 (~2 min, 多数咽下, θ=0.005)</option>
            <option :value="1">随性含服 (~5 min, θ=0.015)</option>
            <option :value="2">标准含服 (~10 min, 推荐标准, θ=0.038)</option>
            <option :value="3">严格含服 (~15-20 min, 吸收充分, θ=0.065)</option>
          </select>
        </div>

        <!-- Gel Area -->
        <div v-if="route === 'gel'">
          <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            凝胶涂抹面积 (cm²)
          </label>
          <input
            type="number"
            v-model.number="gelAreaCm2"
            class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
            placeholder="默认 750 cm² (两只大腿内侧/手臂)"
          />
        </div>

        <!-- Date & Time + Weight -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">用药时间</label>
            <input
              type="datetime-local"
              v-model="dateTimeStr"
              class="w-full px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500"
              required
            />
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">体重 (kg)</label>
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
      </div>

      <!-- Modal Footer -->
      <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50/50 dark:bg-slate-900/50">
        <button
          type="button"
          @click="emit('close')"
          class="px-4 py-2 text-sm font-medium rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          取消
        </button>
        <button
          type="button"
          @click="handleSubmit"
          class="flex items-center gap-1.5 px-5 py-2 text-sm font-medium rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-all"
        >
          <Check class="w-4 h-4" /> 保存记录
        </button>
      </div>
    </div>
  </div>
</template>
