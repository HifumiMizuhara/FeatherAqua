<script setup lang="ts">
import { computed } from 'vue';
import { CalendarClock, CheckCircle2, Clock, Plus, Settings } from 'lucide-vue-next';
import type { DoseEvent, Routine } from '../types';
import { getActiveRoutinesStatus, type NextDueInfo } from '../composables/useRoutines';
import { useNow } from '../composables/useNow';
import { formatTimeH } from '../utils/formatters';
import { describe } from '../utils/entryLabels';
import { t } from '../i18n';

const props = defineProps<{
  routines: Routine[];
  events: DoseEvent[];
}>();

const emit = defineEmits<{
  (e: 'logRoutine', info: NextDueInfo, atScheduledTime: boolean): void;
  (e: 'skipRoutine', info: NextDueInfo): void;
  (e: 'manage'): void;
}>();

const nowMs = useNow();

const items = computed(() =>
  getActiveRoutinesStatus(props.routines, props.events, nowMs.value / 3600000).slice(0, 3)
);

function formatDiff(diffH: number): string {
  const total = Math.max(1, Math.round(Math.abs(diffH) * 60));
  if (total < 60) return t('routine.mins', { n: total });
  if (total < 48 * 60) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m > 0 ? t('routine.hm', { h, m }) : t('routine.hours', { h });
  }
  return t('routine.days', { d: (total / 1440).toFixed(1) });
}
</script>

<template>
  <section
    class="bg-white dark:bg-slate-900 border border-indigo-200/70 dark:border-indigo-900/50 rounded-2xl shadow-sm p-3.5 sm:p-4 space-y-2.5"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
          <CalendarClock class="w-4 h-4" aria-hidden="true" />
        </div>
        <h2 class="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('routine.nextTitle') }}</h2>
      </div>
      <button
        v-if="routines.length"
        type="button"
        @click="emit('manage')"
        class="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500"
      >
        <Settings class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('entry.manage') }}
      </button>
    </div>

    <div v-if="items.length === 0" class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-slate-500 dark:text-slate-400">{{ t(routines.length ? 'routine.allPaused' : 'routine.emptyHint') }}</p>
      <button
        v-if="!routines.length"
        type="button"
        @click="emit('manage')"
        class="inline-flex items-center gap-1 min-h-10 px-3 rounded-lg text-xs font-semibold border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500"
      >
        <Plus class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('routine.setup') }}
      </button>
    </div>
    <div v-else class="space-y-2">
      <div
        v-for="info in items"
        :key="info.routine.id"
        class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border"
        :class="info.isOverdue
          ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900'
          : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800'"
      >
        <div class="min-w-0">
          <div class="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
            <span>{{ info.routine.label || info.routine.entries.map(describe).join(' + ') }}</span>
            <span
              class="text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums"
              :class="info.isOverdue
                ? 'bg-amber-200/80 text-amber-900 dark:bg-amber-900/70 dark:text-amber-100'
                : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200'"
            >
              {{ info.isOverdue ? t('routine.overdueBy', { t: formatDiff(info.diffHours) }) : t('routine.inTime', { t: formatDiff(info.diffHours) }) }}
            </span>
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 tabular-nums">
            <Clock class="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{{ formatTimeH(info.dueTimeH, 'MM-dd HH:mm') }} · {{ info.routine.entries.map(describe).join(' + ') }}</span>
          </div>
          <div v-if="info.isOverdue" class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {{ t('routine.following', { time: formatTimeH(info.followingTimeH, 'MM-dd HH:mm') }) }}
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            v-if="info.isOverdue"
            type="button"
            @click="emit('skipRoutine', info)"
            class="min-h-9 px-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500"
          >
            {{ t('routine.skip') }}
          </button>
          <button
            type="button"
            @click="emit('logRoutine', info, true)"
            class="min-h-9 px-2.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500"
          >
            {{ t('routine.logScheduled') }}
          </button>
          <button
            type="button"
            @click="emit('logRoutine', info, false)"
            class="inline-flex items-center gap-1 min-h-9 px-3 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
          >
            <CheckCircle2 class="w-3.5 h-3.5" aria-hidden="true" /> {{ t('routine.markTaken') }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
