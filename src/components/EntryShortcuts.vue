<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, ChevronUp, Star, Trash2 } from 'lucide-vue-next';
import { presets, template, type Entry } from '../data/doseEntry';
import { t } from '../i18n';
import { describe } from '../utils/entryLabels';

const props = defineProps<{ favorites: Entry[][]; recent: Entry[]; rows: Entry[]; active: number }>();
const emit = defineEmits<{ favorites: [value: Entry[][]]; pick: [items: Entry[]] }>();
const showPresets = ref(false);
const managing = ref(false);
const expanded = ref(false);
const list = computed(() => expanded.value ? props.favorites : props.favorites.slice(0, 4));
const selected = computed(() => JSON.stringify(props.rows.map(template)));
function move(index: number, delta: number) {
  const next = props.favorites.slice();
  next.splice(index + delta, 0, ...next.splice(index, 1));
  emit('favorites', next);
}
function remove(index: number) {
  if (!confirm(t('entry.removeFav'))) return;
  emit('favorites', props.favorites.filter((_, i) => i !== index));
  if (props.favorites.length === 1) managing.value = false;
}
</script>

<template>
  <section v-if="favorites.length">
    <div class="flex items-center justify-between">
      <h4 class="flex items-center gap-1"><Star class="w-4 h-4 text-amber-500 fill-current"/>{{ t('entry.favorites') }}</h4>
      <button class="link" @click="managing = !managing">{{ t(managing ? 'nav.done' : 'entry.manage') }}</button>
    </div>
    <div v-if="managing">
      <div v-for="(group,i) in favorites" :key="i" class="flex items-center gap-1 border-b dark:border-slate-700 py-1">
        <span class="flex-1 text-xs">{{ group.map(describe).join(' + ') }}</span>
        <button class="square" :disabled="!i" :aria-label="t('entry.up')" @click="move(i,-1)"><ChevronUp/></button>
        <button class="square" :disabled="i === favorites.length-1" :aria-label="t('entry.down')" @click="move(i,1)"><ChevronDown/></button>
        <button class="square text-red-500" :aria-label="t('events.delete')" @click="remove(i)"><Trash2/></button>
      </div>
    </div>
    <div v-else class="grid grid-cols-2 gap-2">
      <button v-for="(group,i) in list" :key="i" class="choice text-left"
        :aria-pressed="selected === JSON.stringify(group)" @click="emit('pick',group)">
        <span v-for="(item,j) in group" :key="j" class="block">{{ describe(item) }}</span>
      </button>
      <button v-if="favorites.length > 4" class="link col-span-2" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ t('entry.favorites') }} ({{ favorites.length }}) {{ expanded ? '−' : '+' }}
      </button>
    </div>
  </section>
  <section :class="{ '-my-2': !recent.length && !showPresets }">
    <div class="flex gap-2 items-center justify-between">
      <h4 v-if="recent.length && !showPresets">{{ t('entry.recent') }}</h4>
      <button class="link" :aria-expanded="showPresets" @click="showPresets = !showPresets">
        {{ t('entry.more') }} {{ showPresets ? '−' : '+' }}
      </button>
    </div>
    <div class="grid grid-cols-2 gap-1.5">
      <button v-for="(item,i) in (showPresets ? presets : recent.slice(0, favorites.length ? 2 : 4))" :key="i" class="choice"
        :aria-pressed="JSON.stringify(template(rows[active])) === JSON.stringify(item)" @click="emit('pick',[item])">
        {{ describe(item) }}
      </button>
    </div>
  </section>
</template>
