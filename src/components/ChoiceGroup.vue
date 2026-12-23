<script setup lang="ts" generic="T extends string | number">
import { useId } from 'vue';
const name = useId();
defineProps<{ label: string; options: readonly T[]; display?: (value: T) => string; hideLabel?: boolean }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <fieldset class="min-w-0">
    <legend :class="hideLabel ? 'sr-only' : 'mb-1 text-xs font-medium text-slate-600 dark:text-slate-300'">{{ label }}</legend>
    <div class="flex flex-wrap gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
      <label v-for="option in options" :key="option" class="flex-auto cursor-pointer">
        <input v-model="model" :name="name" type="radio" :value="option" class="sr-only peer" />
        <span class="flex justify-center items-center min-h-9 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700 peer-checked:bg-white dark:peer-checked:bg-slate-700 peer-checked:text-pink-700 dark:peer-checked:text-pink-300 peer-checked:shadow-sm peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-pink-500">
          {{ display ? display(option) : option }}
        </span>
      </label>
    </div>
  </fieldset>
</template>
