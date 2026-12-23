<script setup lang="ts">
import { ref, computed, watch, nextTick, onUnmounted } from 'vue';
import { Printer, X } from 'lucide-vue-next';
import type { DoseEvent, LabResult } from '../types';
import type { PkSimulator } from '../pk/pk_model';
import { convertToPgMl } from '../pk/calibration';
import { windowStats } from '../pk/windowStats';
import { useE2Unit } from '../composables/useUnit';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { formatTimeH, ROUTE_LABELS } from '../utils/formatters';
import { normalizeRoute } from '../pk/pk_model';
import { t } from '../i18n';

const props = defineProps<{
  isOpen: boolean;
  events: DoseEvent[];
  labs: LabResult[];
  simulator: PkSimulator;
  chartImageUrl: string | null;
  calibrationLabel: string;
}>();

const emit = defineEmits<{ (e: 'close'): void }>();

const dialog = ref<HTMLDialogElement>();
let teardown: (() => void) | null = null;
const periodDays = ref<30 | 90 | 0>(30); // 0 = all
const { unitLabel, formatE2 } = useE2Unit();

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

const startH = computed(() => {
  if (!periodDays.value) return -Infinity;
  return Date.now() / 3600000 - periodDays.value * 24;
});

const filteredEvents = computed(() =>
  [...props.events]
    .filter((e) => e.timeH >= startH.value)
    .sort((a, b) => b.timeH - a.timeH)
);

const filteredLabs = computed(() =>
  [...props.labs]
    .filter((l) => l.timeH >= startH.value)
    .sort((a, b) => b.timeH - a.timeH)
);

const stats = computed(() => {
  const nowH = Date.now() / 3600000;
  const s = props.events.length ? (periodDays.value ? nowH - periodDays.value * 24 : props.events[0].timeH) : nowH;
  return windowStats(props.simulator, props.labs.filter((l) => !l.excluded), s, nowH);
});

const generatedDate = computed(() => formatTimeH(Date.now() / 3600000, 'yyyy-MM-dd HH:mm'));

function printReport() {
  window.print();
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" closedby="any" aria-labelledby="report-title" class="report-dialog" @close="isOpen && emit('close')">
      <div class="report-sheet">
        <div class="no-print flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div class="flex items-center gap-2">
            <h1 id="report-title" class="text-base font-bold text-slate-900 dark:text-slate-100">{{ t('report.title') }}</h1>
            <fieldset class="flex gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-xs">
              <legend class="sr-only">{{ t('report.period') }}</legend>
              <label
                v-for="d in ([30, 90, 0] as const)"
                :key="d"
                class="relative cursor-pointer"
              >
                <input
                  v-model="periodDays"
                  type="radio"
                  name="report-period"
                  :value="d"
                  class="sr-only peer"
                />
                <span
                  class="inline-flex items-center px-2.5 min-h-8 rounded-md font-semibold transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-pink-500"
                  :class="periodDays === d ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
                >{{ d ? `${d}d` : t('chart.all') }}</span>
              </label>
            </fieldset>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              autofocus
              @click="printReport"
              class="inline-flex items-center gap-1.5 min-h-10 px-4 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
            >
              <Printer class="w-4 h-4" aria-hidden="true" /> {{ t('report.print') }}
            </button>
            <button
              type="button"
              @click="emit('close')"
              :aria-label="t('misc.close')"
              class="w-10 h-10 grid place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-pink-500"
            >
              <X class="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="print-area overflow-y-auto space-y-5 pt-3 text-slate-900 dark:text-slate-100">
          <div class="flex items-end justify-between border-b border-slate-300 dark:border-slate-700 pb-2">
            <div>
              <h2 class="text-lg font-black">FeatherAqua HRT Summary</h2>
              <p class="text-xs text-slate-500">{{ t('report.generated', { date: generatedDate }) }} · {{ calibrationLabel }}</p>
            </div>
            <div class="text-xs text-slate-500">{{ periodDays ? `${periodDays}d` : t('chart.all') }}</div>
          </div>

          <div v-if="stats" class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div class="border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
              <div class="text-slate-500">E2 Avg</div>
              <div class="text-base font-bold tabular-nums">{{ formatE2(stats.e2Avg) }} {{ unitLabel }}</div>
            </div>
            <div class="border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
              <div class="text-slate-500">E2 Max / Min</div>
              <div class="text-base font-bold tabular-nums">{{ formatE2(stats.e2Max, 0) }} / {{ formatE2(stats.e2Min, 0) }}</div>
            </div>
            <div class="border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
              <div class="text-slate-500">CPA Avg</div>
              <div class="text-base font-bold tabular-nums">{{ stats.cpaAvg.toFixed(1) }} ng/mL</div>
            </div>
            <div class="border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
              <div class="text-slate-500">{{ t('metrics.count') }}</div>
              <div class="text-base font-bold tabular-nums">{{ filteredEvents.length }} / {{ filteredLabs.length }} labs</div>
            </div>
          </div>

          <div v-if="chartImageUrl" class="border border-slate-200 dark:border-slate-700 rounded-xl p-2 bg-white dark:bg-slate-900">
            <img :src="chartImageUrl" alt="PK Simulation Chart" class="w-full h-auto rounded-lg" />
          </div>

          <div class="space-y-1.5">
            <h3 id="report-labs-heading" class="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">{{ t('lab.title') }} ({{ filteredLabs.length }})</h3>
            <div v-if="filteredLabs.length" class="overflow-x-auto" tabindex="0" role="region" aria-labelledby="report-labs-heading">
              <table class="w-full text-xs border-collapse tabular-nums">
                <thead>
                  <tr class="border-b border-slate-300 dark:border-slate-700 text-left">
                    <th scope="col" class="py-1 pr-2">{{ t('lab.time') }}</th>
                    <th scope="col" class="py-1 pr-2 text-right">{{ t('lab.measured') }}</th>
                    <th scope="col" class="py-1 pr-2">{{ t('lab.assay') }}</th>
                    <th scope="col" class="py-1">{{ t('entry.noteLabel') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr v-for="l in filteredLabs" :key="l.id">
                    <td class="py-1 pr-2 whitespace-nowrap">{{ formatTimeH(l.timeH) }}</td>
                    <td class="py-1 pr-2 text-right font-semibold whitespace-nowrap">{{ l.concValue }} {{ l.unit === 'pg/ml' ? 'pg/mL' : 'pmol/L' }} (≈ {{ formatE2(convertToPgMl(l.concValue, l.unit)) }} {{ unitLabel }})</td>
                    <td class="py-1 pr-2">{{ l.assay ? l.assay.toUpperCase() : '—' }}</td>
                    <td class="py-1">{{ l.note || (l.excluded ? t('lab.excludedShort') : '—') }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="text-xs text-slate-500">{{ t('lab.empty') }}</p>
          </div>

          <div class="space-y-1.5">
            <h3 id="report-events-heading" class="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">{{ t('events.history') }} ({{ filteredEvents.length }})</h3>
            <div v-if="filteredEvents.length" class="overflow-x-auto" tabindex="0" role="region" aria-labelledby="report-events-heading">
              <table class="w-full text-xs border-collapse tabular-nums">
                <thead>
                  <tr class="border-b border-slate-300 dark:border-slate-700 text-left">
                    <th scope="col" class="py-1 pr-2">{{ t('events.time') }}</th>
                    <th scope="col" class="py-1 pr-2">{{ t('events.route') }}</th>
                    <th scope="col" class="py-1 pr-2">{{ t('events.compound') }}</th>
                    <th scope="col" class="py-1 pr-2 text-right">{{ t('events.dose') }}</th>
                    <th scope="col" class="py-1">{{ t('entry.noteLabel') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr v-for="ev in filteredEvents.slice(0, 60)" :key="ev.id">
                    <td class="py-1 pr-2 whitespace-nowrap">{{ formatTimeH(ev.timeH) }}</td>
                    <td class="py-1 pr-2 whitespace-nowrap">{{ ROUTE_LABELS[normalizeRoute(ev.route)]?.label ?? ev.route }}</td>
                    <td class="py-1 pr-2">{{ ev.ester }}</td>
                    <td class="py-1 pr-2 text-right whitespace-nowrap">
                      {{ ev.extras?.releaseRateUGPerDay ? `${ev.extras.releaseRateUGPerDay} µg/d` : `${ev.doseMG} mg` }}
                    </td>
                    <td class="py-1">{{ ev.extras?.note ?? '' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="filteredEvents.length > 60" class="text-[11px] text-slate-500">{{ t('report.truncated', { n: filteredEvents.length }) }}</p>
          </div>

          <p class="text-[11px] text-slate-500 border-t border-slate-200 dark:border-slate-700 pt-2">{{ t('nav.disclaimer') }}</p>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.report-dialog {
  @apply bg-transparent text-slate-900 dark:text-slate-100 p-0 w-[min(calc(100vw-1rem),56rem)] max-h-[94dvh] m-auto;
}
.report-sheet {
  @apply bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-5 sm:p-6 flex flex-col max-h-[92dvh] overflow-hidden;
}
@media print {
  .no-print { display: none !important; }
  .report-dialog {
    position: static !important;
    width: 100% !important;
    max-width: none !important;
    max-height: none !important;
    margin: 0 !important;
  }
  .report-sheet {
    border: none !important;
    box-shadow: none !important;
    max-height: none !important;
    overflow: visible !important;
    padding: 0 !important;
    background: #fff !important;
    color: #000 !important;
  }
  .print-area {
    overflow: visible !important;
    color: #000 !important;
  }
}
</style>
