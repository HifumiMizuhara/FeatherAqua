<script setup lang="ts">
import {
  HeartPulse,
  Plus,
  ArrowUpDown,
  Moon,
  Sun,
  FileJson,
  BookOpen
} from 'lucide-vue-next';

defineProps<{
  darkMode: boolean;
}>();

const emit = defineEmits<{
  (e: 'toggleDark'): void;
  (e: 'openAddModal'): void;
  (e: 'openImportExport'): void;
}>();
</script>

<template>
  <header class="bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 sticky top-0 z-30 transition-colors">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
      <!-- Left: Logo & Title -->
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-9 h-9 sm:w-10 sm:h-10 flex-shrink-0 rounded-2xl bg-gradient-to-tr from-pink-500 to-indigo-500 p-0.5 shadow-md shadow-pink-500/20 flex items-center justify-center">
          <div class="w-full h-full bg-white dark:bg-slate-900 rounded-[14px] flex items-center justify-center">
            <HeartPulse class="w-4 h-4 sm:w-5 sm:h-5 text-pink-500 animate-pulse" />
          </div>
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 sm:gap-2">
            <h1 class="text-sm sm:text-base font-black tracking-tight text-slate-900 dark:text-white truncate">
              FeatherAqua <span class="text-pink-600 dark:text-pink-400 font-extrabold">PK</span>
            </h1>
            <span class="hidden md:inline-block px-2 py-0.5 text-[10px] font-semibold bg-pink-100 text-pink-700 dark:bg-pink-900/50 dark:text-pink-300 rounded-full">
              v1.0 LC-MS/MS 校准
            </span>
          </div>
          <p class="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 hidden sm:block truncate">
            跨性别女性 (Transfem GAHT) 血药浓度动力学模拟
          </p>
        </div>
      </div>

      <!-- Right: Action Buttons -->
      <div class="flex items-center gap-2">
        <button
          @click="emit('openAddModal')"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-gradient-to-r from-pink-600 to-pink-500 hover:from-pink-700 hover:to-pink-600 text-white shadow-sm shadow-pink-500/25 transition-all"
        >
          <Plus class="w-3.5 h-3.5" />
          <span>录入用药</span>
        </button>

        <button
          @click="emit('openImportExport')"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-all"
        >
          <FileJson class="w-3.5 h-3.5 text-indigo-500" />
          <span class="hidden sm:inline">导入 / 导出</span>
        </button>

        <button
          @click="emit('toggleDark')"
          class="p-2 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          :title="darkMode ? '切换浅色模式' : '切换深色模式'"
        >
          <Sun v-if="darkMode" class="w-4 h-4 text-amber-400" />
          <Moon v-else class="w-4 h-4 text-slate-600" />
        </button>
      </div>
    </div>
  </header>
</template>
