<script setup lang="ts">
import { computed } from 'vue';
import { Unplug, RefreshCw, Layers } from 'lucide-vue-next';
import type { DoseEvent } from '../types';
import { findPatchRemoval, normalizeRoute } from '../pk/pk_model';
import { DEFAULT_PATCH_WEAR_HOURS } from '../data/doseEntry';
import { useNow } from '../composables/useNow';
import { formatTimeH } from '../utils/formatters';
import { t } from '../i18n';

const props = defineProps<{
  events: DoseEvent[];
}>();

const emit = defineEmits<{
  (e: 'removePatch', patch: DoseEvent): void;
  (e: 'exchangePatch', patch: DoseEvent): void;
}>();

const nowMs = useNow();

const activeList = computed(() => {
  const nowH = nowMs.value / 3600000;
  return props.events
    .filter((ev) => {
      if (normalizeRoute(ev.route) !== 'patchApply' || ev.timeH > nowH) return false;
      const removal = findPatchRemoval(ev, props.events);
      return !removal || removal.timeH > nowH;
    })
    .sort((a, b) => a.timeH - b.timeH)
    .map((patch) => {
      const wearH = Number(patch.extras?.plannedWearHours) > 0
        ? Number(patch.extras?.plannedWearHours)
        : DEFAULT_PATCH_WEAR_HOURS;
      const elapsedH = Math.max(0, nowH - patch.timeH);
      const remainH = wearH - elapsedH;
      const pct = Math.min(100, Math.round((elapsedH / wearH) * 100));
      const rate = patch.extras?.releaseRateUGPerDay;
      const label = rate ? `${rate} µg/d` : `${patch.ester} ${patch.doseMG} mg`;
      return {
        patch,
        label,
        wearH,
        elapsedH,
        remainH,
        pct,
        isOverdue: remainH < 0,
        isDueSoon: remainH >= 0 && remainH <= 4,
        dueTimeStr: formatTimeH(patch.timeH + wearH, 'MM-dd HH:mm'),
      };
    });
});

function formatDur(hours: number): string {
  const totalMin = Math.round(Math.abs(hours) * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return t('patch.durDays', { d, h: rh });
  }
  return t('entry.elapsed', { h, m }).replace(/^.+?(\d)/, '$1');
}
</script>

<template>
  <section
    v-if="activeList.length > 0"
    class="bg-white dark:bg-slate-900 border border-cyan-200/70 dark:border-cyan-900/50 rounded-2xl shadow-sm p-3.5 sm:p-4 space-y-2.5"
  >
    <div class="flex items-center gap-2">
      <div class="w-7 h-7 rounded-xl bg-cyan-100 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
        <Layers class="w-4 h-4" aria-hidden="true" />
      </div>
      <h2 class="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
        {{ t('patch.activeTitle', { n: activeList.length }) }}
      </h2>
    </div>

    <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
      <div
        v-for="item in activeList"
        :key="item.patch.id"
        class="rounded-xl p-3 border space-y-2"
        :class="item.isOverdue
          ? 'bg-red-50/60 dark:bg-red-950/25 border-red-200 dark:border-red-900'
          : item.isDueSoon
            ? 'bg-amber-50/60 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900'
            : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800'"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
              <span>{{ item.label }}</span>
              <span v-if="item.patch.extras?.note" class="font-normal text-[11px] text-slate-500 dark:text-slate-400 truncate">{{ item.patch.extras.note }}</span>
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {{ t('patch.appliedAt', { time: formatTimeH(item.patch.timeH, 'MM-dd HH:mm') }) }} ·
              {{ t('patch.planned', { h: item.wearH }) }}
            </div>
          </div>
          <span
            class="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-lg shrink-0 tabular-nums"
            :class="item.isOverdue
              ? 'bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-200'
              : item.isDueSoon
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200'"
          >
            <span
              v-if="item.isOverdue || item.isDueSoon"
              class="w-1.5 h-1.5 rounded-full shrink-0 motion-safe:animate-pulse"
              :class="item.isOverdue ? 'bg-red-500' : 'bg-amber-500'"
              aria-hidden="true"
            ></span>
            {{ item.isOverdue ? t('patch.overdue', { dur: formatDur(item.remainH) }) : t('patch.remaining', { dur: formatDur(item.remainH) }) }}
          </span>
        </div>

        <div class="space-y-1">
          <div
            class="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
            role="progressbar"
            :aria-valuenow="item.pct"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="item.label"
          >
            <div
              class="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
              :class="item.isOverdue ? 'bg-red-500' : item.isDueSoon ? 'bg-amber-500' : 'bg-cyan-500'"
              :style="{ width: `${item.pct}%` }"
            ></div>
          </div>
          <div class="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{{ formatDur(item.elapsedH) }} / {{ item.wearH }}h ({{ item.pct }}%)</span>
            <span>{{ t('patch.dueAt', { time: item.dueTimeStr }) }}</span>
          </div>
        </div>

        <div class="flex items-center justify-end gap-1.5">
          <button
            type="button"
            @click="emit('removePatch', item.patch)"
            class="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cyan-500"
          >
            <Unplug class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('events.removeThisPatch') }}
          </button>
          <button
            type="button"
            @click="emit('exchangePatch', item.patch)"
            class="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500"
          >
            <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('patch.exchange') }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
