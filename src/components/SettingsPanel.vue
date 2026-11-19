<script setup lang="ts">
import { t, localePref, setLocalePref, type LocalePref } from '../i18n';
import { Upload, Download, Sparkles, Trash2, Info, Languages, SunMoon, Database, ShieldAlert } from 'lucide-vue-next';

defineProps<{
  darkMode: boolean;
  eventCount: number;
  labCount: number;
}>();

const emit = defineEmits<{
  (e: 'setDark', v: boolean): void;
  (e: 'openImport'): void;
  (e: 'openExport'): void;
  (e: 'loadExample'): void;
  (e: 'clearAll'): void;
}>();

const LOCALES: { v: LocalePref; label: string }[] = [
  { v: 'auto', label: 'Auto' },
  { v: 'ja', label: '日本語' },
  { v: 'zh', label: '中文' },
];

const card = 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm';
const seg = 'flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl';
const segBtn = (on: boolean) =>
  'px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ' +
  (on
    ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-300 shadow-sm'
    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white');
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-2 items-start">
    <!-- データ管理 -->
    <section :class="card" class="p-4 sm:p-5 space-y-3 lg:row-span-2">
      <div class="flex items-center gap-2">
        <Database class="w-4 h-4 text-indigo-500" />
        <h2 class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('数据管理') }}</h2>
      </div>
      <p class="text-xs text-slate-500 dark:text-slate-400">
        {{ t('当前共 {n} 条用药记录、{m} 条验血记录', { n: eventCount, m: labCount }) }}
      </p>
      <p class="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/60 rounded-xl px-3 py-2">
        {{ t('数据仅保存在本浏览器中，清除网站数据会导致记录丢失，请定期导出备份。') }}
      </p>

      <div class="divide-y divide-slate-100 dark:divide-slate-800">
        <button class="w-full flex items-center gap-3 py-3 text-left group" @click="emit('openImport')">
          <span class="w-9 h-9 rounded-xl bg-pink-50 dark:bg-pink-950/50 text-pink-600 dark:text-pink-300 flex items-center justify-center shrink-0"><Upload class="w-4 h-4" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-pink-600">{{ t('导入 JSON') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('从文件或粘贴的文本恢复记录') }}</span>
          </span>
        </button>
        <button class="w-full flex items-center gap-3 py-3 text-left group" @click="emit('openExport')">
          <span class="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0"><Download class="w-4 h-4" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-indigo-600">{{ t('导出 JSON') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('备份当前记录，或在其他设备上使用') }}</span>
          </span>
        </button>
        <button class="w-full flex items-center gap-3 py-3 text-left group" @click="emit('loadExample')">
          <span class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"><Sparkles class="w-4 h-4" /></span>
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-pink-600">{{ t('载入示例') }}</span>
            <span class="block text-xs text-slate-500 dark:text-slate-400">{{ t('用示例数据体验模拟效果（会覆盖当前记录）') }}</span>
          </span>
        </button>
      </div>

      <div class="rounded-xl border border-red-200 dark:border-red-900/60 p-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-start gap-2 min-w-0">
          <ShieldAlert class="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          <div>
            <div class="text-xs font-bold text-red-700 dark:text-red-400">{{ t('危险操作') }}</div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400">{{ t('删除全部用药记录与验血记录，无法撤销。') }}</div>
          </div>
        </div>
        <button
          class="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
          :disabled="eventCount === 0 && labCount === 0"
          @click="emit('clearAll')"
        >
          <Trash2 class="w-3.5 h-3.5" /> {{ t('清空全部数据') }}
        </button>
      </div>
    </section>

    <!-- 表示 -->
    <section :class="card" class="p-4 sm:p-5 space-y-4">
      <h2 class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ t('外观') }}</h2>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Languages class="w-4 h-4 text-slate-400" /> {{ t('语言') }}
        </span>
        <div :class="seg" role="radiogroup">
          <button
            v-for="l in LOCALES"
            :key="l.v"
            role="radio"
            :aria-checked="localePref === l.v"
            :class="segBtn(localePref === l.v)"
            @click="setLocalePref(l.v)"
          >{{ l.v === 'auto' ? t('自动') : l.label }}</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <SunMoon class="w-4 h-4 text-slate-400" /> {{ t('主题') }}
        </span>
        <div :class="seg" role="radiogroup">
          <button role="radio" :aria-checked="!darkMode" :class="segBtn(!darkMode)" @click="emit('setDark', false)">{{ t('浅色') }}</button>
          <button role="radio" :aria-checked="darkMode" :class="segBtn(darkMode)" @click="emit('setDark', true)">{{ t('深色') }}</button>
        </div>
      </div>
    </section>

    <!-- モデルについて -->
    <section :class="card" class="p-4 sm:p-5 space-y-2 text-xs text-slate-500 dark:text-slate-400">
      <div class="flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-slate-100">
        <Info class="w-4 h-4 text-pink-500" />
        <h2>{{ t('关于模型') }}</h2>
      </div>
      <p class="font-semibold text-slate-600 dark:text-slate-300">{{ t('科学来源与药代动力学计算模型校准说明') }}</p>
      <p class="leading-relaxed">
        {{ t('本模型基于现代高精度液相色谱-串联质谱 (LC-MS/MS) 临床文献校准。舌下含服采用双路径 Bateman 房室模型（Doll et al. 2022, Cirrincione et al. 2021）；口服途径拟合肝脏首过代谢及硫酸雌酮迟滞储库（Kuhnz et al. 1993）；透皮贴剂支持零级恒定释放模型（Hisamitsu Estrana 标定）；肌注/皮下注射基于两相迟滞水解动力学（Oriowo 1980, Schiavon 1988）；醋酸环丙孕酮 (CPA) 采用 38 小时终末消除半衰期模型。') }}
      </p>
      <p class="leading-relaxed">{{ t('验血校准采用 Ornstein–Uhlenbeck 卡尔曼滤波（参考 Transmtf-HRT-Tracker）。') }}</p>
    </section>
  </div>
</template>
