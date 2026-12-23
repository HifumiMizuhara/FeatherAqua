<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, ChevronUp, Star, Trash2 } from 'lucide-vue-next';
import { presets, template, type Entry } from '../data/doseEntry';
import { askConfirm } from '../composables/useConfirm';
import { t } from '../i18n';
import { describe } from '../utils/entryLabels';

const props = defineProps<{ favorites: Entry[][]; recent: Entry[]; rows: Entry[]; active: number }>();
const emit = defineEmits<{ favorites: [value: Entry[][]]; pick: [items: Entry[]] }>();

const mode = ref<'favorites' | 'recent' | 'presets'>(
  props.favorites.length > 0 ? 'favorites' : props.recent.length > 0 ? 'recent' : 'presets'
);
const managing = ref(false);
watch(() => props.favorites.length, count => {
  if (!count && mode.value === 'favorites') {
    managing.value = false;
    mode.value = props.recent.length ? 'recent' : 'presets';
  }
});
const selectedBatchKey = computed(() => JSON.stringify(props.rows.map(template)));
const selectedSingleKey = computed(() => JSON.stringify(template(props.rows[props.active])));

const showTabs = computed(() => (props.favorites.length > 0 ? 1 : 0) + (props.recent.length > 0 ? 1 : 0) + 1 > 1);

function move(index: number, delta: number) {
  const next = props.favorites.slice();
  next.splice(index + delta, 0, ...next.splice(index, 1));
  emit('favorites', next);
}

async function remove(index: number) {
  const ok = await askConfirm({
    message: t('entry.removeFav'),
    confirmLabel: t('events.delete'),
    destructive: true,
  });
  if (!ok) return;
  const next = props.favorites.filter((_, i) => i !== index);
  emit('favorites', next);
}

const currentItems = computed<{ label: string; key: string; items: Entry[]; active: boolean }[]>(() => {
  if (mode.value === 'favorites') {
    return props.favorites.map((group) => {
      const key = JSON.stringify(group);
      return {
        label: group.map(describe).join(' + '),
        key,
        items: group,
        active: selectedBatchKey.value === key,
      };
    });
  }
  const src = mode.value === 'recent' ? props.recent.slice(0, 6) : presets;
  return src.map((item) => {
    const key = JSON.stringify(item);
    return {
      label: describe(item),
      key,
      items: [item],
      active: selectedSingleKey.value === key,
    };
  });
});
</script>

<template>
  <section class="shortcuts-strip" :aria-label="t('entry.more')">
    <div class="flex items-center justify-between gap-2 mb-1.5">
      <div v-if="showTabs" class="flex flex-wrap items-center gap-x-3 text-xs">
        <button
          v-if="favorites.length"
          type="button"
          class="tab-link inline-flex items-center gap-1"
          :data-active="mode === 'favorites' || undefined"
          @click="mode = 'favorites'; managing = false"
        >
          <Star class="w-3 h-3 text-amber-500 fill-current" aria-hidden="true" />
          {{ t('entry.favorites') }}
        </button>
        <button
          v-if="recent.length"
          type="button"
          class="tab-link"
          :data-active="mode === 'recent' || undefined"
          @click="mode = 'recent'; managing = false"
        >{{ t('entry.recent') }}</button>
        <button
          type="button"
          class="tab-link"
          :data-active="mode === 'presets' || undefined"
          @click="mode = 'presets'; managing = false"
        >{{ t('entry.more') }}</button>
      </div>
      <span v-else class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{{ t('entry.more') }}</span>

      <button
        v-if="mode === 'favorites' && favorites.length"
        type="button"
        class="text-[11px] font-medium text-slate-500 hover:text-pink-600 dark:text-slate-400 dark:hover:text-pink-400 rounded px-1 min-h-7 transition-colors"
        @click="managing = !managing"
      >{{ t(managing ? 'nav.done' : 'entry.manage') }}</button>
    </div>

    <!-- Favorites reorder/delete mode -->
    <div v-if="managing && mode === 'favorites'" class="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 px-2.5">
      <div v-for="(group, i) in favorites" :key="i" class="flex items-center gap-1 py-1.5">
        <span class="flex-1 text-xs text-slate-700 dark:text-slate-200 truncate">{{ group.map(describe).join(' + ') }}</span>
        <button type="button" class="icon-btn" :disabled="!i" :aria-label="t('entry.up')" @click="move(i, -1)">
          <ChevronUp class="w-4 h-4" aria-hidden="true" />
        </button>
        <button type="button" class="icon-btn" :disabled="i === favorites.length - 1" :aria-label="t('entry.down')" @click="move(i, 1)">
          <ChevronDown class="w-4 h-4" aria-hidden="true" />
        </button>
        <button type="button" class="icon-btn hover:text-red-600 dark:hover:text-red-400" :aria-label="t('events.delete')" @click="remove(i)">
          <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!-- Compact single-row horizontal chip strip -->
    <div v-else class="relative">
      <div :key="mode" class="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          v-for="(item, i) in currentItems"
          :key="`${mode}-${i}`"
          type="button"
          class="chip"
          :aria-pressed="item.active"
          @click="emit('pick', item.items)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.tab-link {
  @apply relative py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors whitespace-nowrap rounded;
}
.tab-link[data-active] {
  @apply text-slate-900 dark:text-slate-100 font-semibold;
}
.tab-link[data-active]::after {
  content: "";
  position: absolute;
  inset: auto 0 0;
  border-block-end: 2px solid theme('colors.pink.500');
  border-radius: 9999px;
}
.chip {
  @apply shrink-0 whitespace-nowrap min-h-8 px-3 py-1 rounded-full text-xs font-medium bg-slate-100/90 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors border border-transparent;
}
.chip[aria-pressed="true"] {
  @apply bg-pink-50 dark:bg-pink-950/60 text-pink-700 dark:text-pink-200 border-pink-300/80 dark:border-pink-800;
}
.icon-btn {
  @apply w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed transition-colors;
}
</style>
