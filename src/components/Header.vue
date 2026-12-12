<script setup lang="ts">
import { t } from '../i18n';
import { HeartPulse, Plus, Moon, Sun } from 'lucide-vue-next';
import type { Component } from 'vue';

export interface TabDef {
  id: string;
  label: string;
  icon: Component;
  badge?: number;
}

defineProps<{
  darkMode: boolean;
  tabs: TabDef[];
  activeTab: string;
}>();

const emit = defineEmits<{
  (e: 'toggleDark'): void;
  (e: 'openAddModal'): void;
  (e: 'selectTab', id: string): void;
}>();
</script>

<template>
  <header class="bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 sticky top-0 z-30 transition-colors pt-[env(safe-area-inset-top)]">
    <div class="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
      <!-- Logo -->
      <div class="flex items-center gap-2 min-w-0">
        <div class="w-8 h-8 shrink-0 rounded-xl bg-gradient-to-tr from-pink-500 to-indigo-500 flex items-center justify-center shadow-sm">
          <HeartPulse class="w-4 h-4 text-white" />
        </div>
        <div class="min-w-0">
          <h1 class="text-sm sm:text-base font-black tracking-tight text-slate-900 dark:text-white leading-tight">FeatherAqua</h1>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block md:hidden xl:block truncate leading-tight">
            {{ t('metrics.subtitle') }}
          </p>
        </div>
      </div>

      <!-- Desktop tabs -->
      <nav class="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl" :aria-label="t('nav.main')" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          role="tab"
          :aria-selected="activeTab === tab.id"
          @click="emit('selectTab', tab.id)"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap"
          :class="activeTab === tab.id
            ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
        >
          <component :is="tab.icon" class="w-3.5 h-3.5" />
          {{ tab.label }}
          <span
            v-if="tab.badge"
            class="min-w-[1.25rem] px-1 py-px text-[10px] leading-none rounded-full text-center"
            :class="activeTab === tab.id ? 'bg-pink-100 text-pink-700 dark:bg-pink-900/60 dark:text-pink-200' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'"
          >{{ tab.badge }}</span>
        </button>
      </nav>

      <!-- Actions -->
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          @click="emit('openAddModal')"
          class="flex items-center gap-1 px-3 min-h-11 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors whitespace-nowrap"
        >
          <Plus class="w-4 h-4" />
          <span>{{ t('nav.record') }}</span>
        </button>
        <button
          @click="emit('toggleDark')"
          class="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          :title="darkMode ? t('metrics.light') : t('metrics.dark')"
          :aria-label="darkMode ? t('metrics.light') : t('metrics.dark')"
        >
          <Sun v-if="darkMode" class="w-4 h-4 text-amber-400" />
          <Moon v-else class="w-4 h-4" />
        </button>
      </div>
    </div>
  </header>

  <!-- Mobile bottom tab bar -->
  <nav
    class="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 pb-[env(safe-area-inset-bottom)]"
    :aria-label="t('nav.main')"
    role="tablist"
  >
    <div class="grid" :style="{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        role="tab"
        :aria-selected="activeTab === tab.id"
        @click="emit('selectTab', tab.id)"
        class="relative flex flex-col items-center justify-center gap-0.5 h-14 text-[10px] font-semibold transition-colors"
        :class="activeTab === tab.id ? 'text-pink-600 dark:text-pink-300' : 'text-slate-500 dark:text-slate-400'"
      >
        <span class="relative">
          <component :is="tab.icon" class="w-5 h-5" />
          <span
            v-if="tab.badge"
            class="absolute -top-1.5 -right-3 min-w-[1rem] px-1 text-[9px] leading-4 rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200 text-center"
          >{{ tab.badge > 99 ? '99+' : tab.badge }}</span>
        </span>
        <span class="truncate max-w-full px-1">{{ tab.label }}</span>
        <span v-if="activeTab === tab.id" class="absolute top-0 inset-x-6 h-0.5 rounded-full bg-pink-500"></span>
      </button>
    </div>
  </nav>
</template>
