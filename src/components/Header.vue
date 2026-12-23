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

function onNavClick(e: MouseEvent, id: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  emit('selectTab', id);
}
</script>

<template>
  <header class="bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 sticky top-0 z-30 transition-colors pt-[env(safe-area-inset-top)]">
    <div class="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
      <!-- Logo -->
      <a
        href="#home"
        @click="onNavClick($event, 'home')"
        class="flex items-center gap-2 min-w-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
      >
        <div class="w-8 h-8 shrink-0 rounded-xl bg-gradient-to-tr from-pink-500 to-indigo-500 flex items-center justify-center shadow-sm">
          <HeartPulse class="w-4 h-4 text-white" />
        </div>
        <div class="min-w-0">
          <h1 class="text-sm sm:text-base font-black tracking-tight text-slate-900 dark:text-white leading-tight">FeatherAqua</h1>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block md:hidden xl:block truncate leading-tight">
            {{ t('metrics.subtitle') }}
          </p>
        </div>
      </a>

      <!-- Desktop navigation -->
      <nav class="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl" :aria-label="t('nav.main')">
        <a
          v-for="tab in tabs"
          :key="tab.id"
          :href="tab.id === 'home' ? '#home' : `#${tab.id}`"
          :aria-current="activeTab === tab.id ? 'page' : undefined"
          @click="onNavClick($event, tab.id)"
          class="relative flex items-center gap-1.5 px-3 py-1.5 min-h-9 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pink-500"
          :class="activeTab === tab.id
            ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm nav-active-indicator'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'"
        >
          <component :is="tab.icon" class="w-3.5 h-3.5" aria-hidden="true" />
          {{ tab.label }}
          <span
            v-if="tab.badge"
            class="min-w-[1.25rem] px-1 py-px text-[10px] leading-none rounded-full text-center"
            :class="activeTab === tab.id ? 'bg-pink-100 text-pink-700 dark:bg-pink-900/60 dark:text-pink-200' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'"
          >{{ tab.badge }}</span>
        </a>
      </nav>

      <!-- Actions -->
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          @click="emit('openAddModal')"
          class="flex items-center gap-1 px-3 min-h-11 text-xs font-semibold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
        >
          <Plus class="w-4 h-4" aria-hidden="true" />
          <span>{{ t('nav.record') }}</span>
        </button>
        <button
          type="button"
          @click="emit('toggleDark')"
          class="w-11 h-11 flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pink-500"
          :title="darkMode ? t('metrics.light') : t('metrics.dark')"
          :aria-label="darkMode ? t('metrics.light') : t('metrics.dark')"
        >
          <Sun v-if="darkMode" class="w-[18px] h-[18px] text-amber-400" aria-hidden="true" />
          <Moon v-else class="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>

  <!-- Mobile bottom navigation bar -->
  <nav
    class="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 pb-[env(safe-area-inset-bottom)]"
    :aria-label="t('nav.main')"
  >
    <div class="grid" :style="{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }">
      <a
        v-for="tab in tabs"
        :key="tab.id"
        :href="tab.id === 'home' ? '#home' : `#${tab.id}`"
        :aria-current="activeTab === tab.id ? 'page' : undefined"
        @click="onNavClick($event, tab.id)"
        class="relative flex flex-col items-center justify-center gap-0.5 h-14 text-[10px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-pink-500"
        :class="activeTab === tab.id ? 'text-pink-600 dark:text-pink-300' : 'text-slate-500 dark:text-slate-400'"
      >
        <span class="relative">
          <component :is="tab.icon" class="w-5 h-5" aria-hidden="true" />
          <span
            v-if="tab.badge"
            class="absolute -top-1 -right-2.5 min-w-[0.95rem] px-0.5 text-[9px] leading-[0.95rem] rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200 text-center"
          >{{ tab.badge > 99 ? '99+' : tab.badge }}</span>
        </span>
        <span class="truncate max-w-full px-1">{{ tab.label }}</span>
        <span
          v-if="activeTab === tab.id"
          aria-hidden="true"
          class="absolute top-0 inset-x-5 border-t-2 border-pink-500"
        ></span>
      </a>
    </div>
  </nav>
</template>

<style scoped>
.nav-active-indicator::after {
  content: "";
  position: absolute;
  inset: auto 0.5rem 0;
  border-block-end: 2px solid theme('colors.pink.500');
}
</style>
