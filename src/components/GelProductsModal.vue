<script setup lang="ts">
import ChoiceGroup from './ChoiceGroup.vue';
import { sites } from '../utils/entryLabels';
import { askConfirm } from '../composables/useConfirm';
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { Droplets, Plus, Trash2, X } from 'lucide-vue-next';
import type { GelProduct } from '../types';
import { BUILTIN_GEL_PRODUCTS } from '../data/gelProducts';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { t } from '../i18n';

const props = defineProps<{
  isOpen: boolean;
  products: GelProduct[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'update', products: GelProduct[]): void;
}>();

const dialog = ref<HTMLDialogElement>();
let teardown: (() => void) | null = null;

const name = ref('');
const mgPerUnit = ref<number>(0.75);
const unitLabel = ref('pump');
const defaultSite = ref<number>(0);
const defaultAreaCm2 = ref<number>(750);

watch(
  () => props.isOpen,
  async (open) => {
    await nextTick();
    const el = dialog.value;
    if (!el) return;
    if (open) {
      if (!el.open) el.showModal();
      if (!teardown) teardown = useLightDismissFallback(el);
    } else if (el.open) {
      el.close();
    }
  }
);

onUnmounted(() => teardown?.());

function addProduct() {
  if (!name.value.trim() || !Number.isFinite(mgPerUnit.value) || mgPerUnit.value <= 0) return;
  const item: GelProduct = {
    id: `gel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: name.value.trim(),
    mgPerUnit: Number(mgPerUnit.value),
    unitLabel: unitLabel.value.trim() || 'pump',
    defaultSite: defaultSite.value,
    defaultAreaCm2: Math.max(10, Number(defaultAreaCm2.value) || 750),
  };
  emit('update', [...props.products, item]);
  name.value = '';
}

async function remove(id: string) {
  if (!await askConfirm({
    message: t('calc.confirmDelete'),
    confirmLabel: t('events.delete'),
    destructive: true,
  })) return;
  emit('update', props.products.filter((p) => p.id !== id));
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" closedby="any" aria-labelledby="gel-modal-title" class="gp-dialog" @close="isOpen && emit('close')">
      <div class="gp-sheet">
        <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div class="flex items-center gap-2">
            <Droplets class="w-5 h-5 text-emerald-500" aria-hidden="true" />
            <h1 id="gel-modal-title" class="text-base font-bold">{{ t('calc.gelManageTitle') }}</h1>
          </div>
          <button type="button" @click="emit('close')" :aria-label="t('misc.close')" class="w-10 h-10 grid place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500">
            <X class="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div class="overflow-y-auto space-y-4 py-3 flex-1 min-h-0 text-xs">
          <form class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2" @submit.prevent="addProduct">
            <input v-model="name" type="text" required pattern=".*\S.*" autofocus :aria-label="t('calc.gelNamePlaceholder')" :placeholder="t('calc.gelNamePlaceholder')" class="w-full min-h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            <ChoiceGroup v-model="defaultSite" :label="t('entry.site')" :options="[0, 1, 2]" :display="i => t(sites[i])" />
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <label>
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">mg / {{ unitLabel || t('calc.unitName') }}</span>
                <input v-model.number="mgPerUnit" type="number" min="0.01" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </label>
              <label>
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('calc.unitName') }}</span>
                <input v-model="unitLabel" type="text" pattern=".*\S.*" required class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </label>
              <label>
                <span class="block text-[10px] font-semibold text-slate-500 mb-0.5">{{ t('events.area') }}</span>
                <input v-model.number="defaultAreaCm2" type="number" min="10" step="any" required inputmode="decimal" class="w-full min-h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </label>
            </div>
            <button type="submit" class="w-full min-h-10 flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500">
              <Plus class="w-4 h-4" aria-hidden="true" /> {{ t('lab.add') }}
            </button>
          </form>

          <div v-if="products.length" class="space-y-1.5">
            <h2 class="text-[11px] font-bold text-slate-500">{{ t('calc.customProducts') }}</h2>
            <div v-for="p in products" :key="p.id" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <div class="font-bold">{{ p.name }}</div>
                <div class="text-[11px] text-slate-500 tabular-nums">{{ p.mgPerUnit }} mg / {{ p.unitLabel }} · {{ t(sites[p.defaultSite ?? 0]) }} · {{ p.defaultAreaCm2 ?? 750 }} cm²</div>
              </div>
              <button type="button" :aria-label="t('events.delete')" @click="remove(p.id)" class="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500">
                <Trash2 class="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <h2 class="text-[11px] font-bold text-slate-500">{{ t('calc.builtinProducts') }}</h2>
            <div v-for="p in BUILTIN_GEL_PRODUCTS" :key="p.id" class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
              <div class="font-semibold">{{ p.name }}</div>
              <div class="text-[11px] text-slate-500 tabular-nums">{{ p.mgPerUnit }} mg / {{ p.unitLabel }} · {{ t(sites[p.defaultSite ?? 0]) }} · {{ p.defaultAreaCm2 }} cm²</div>
            </div>
          </div>
        </div>

        <div class="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button type="button" @click="emit('close')" class="min-h-10 px-4 rounded-xl text-xs font-semibold bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500">{{ t('nav.done') }}</button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.gp-dialog {
  @apply bg-transparent text-slate-900 dark:text-slate-100 p-0 w-[min(calc(100vw-1rem),32rem)] max-h-[92dvh] m-auto;
}
.gp-sheet {
  @apply bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-5 flex flex-col max-h-[90dvh] overflow-hidden;
}
</style>
