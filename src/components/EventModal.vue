<script setup lang="ts">
import { computed, nextTick, watch, onMounted, onUnmounted, ref } from 'vue';
import { Check, ChevronDown, Minus, Plus, Star, Trash2, X, AlertTriangle, Syringe, Droplets, Pill, Timer, Square, Scissors, Clock3 } from 'lucide-vue-next';
import type { DoseEvent, GelProduct } from '../types';
import { ROUTE_ALLOWED_ESTERS } from '../types/routes';
import { activePatches, DEFAULT_PATCH_WEAR_HOURS, duplicateExists, entry, makeEvent, presets, recentEntries, template, type Entry } from '../data/doseEntry';
import { BUILTIN_GEL_PRODUCTS } from '../data/gelProducts';
import { findPatchRemoval, getPatchInstanceId, normalizeRoute } from '../pk/pk_model';
import { askConfirm } from '../composables/useConfirm';
import { formatDateTimeLocalInput as local, formatTimeH, timeHToDate, ESTER_LABELS } from '../utils/formatters';
import { describe, durations, routeLabel, sites } from '../utils/entryLabels';
import { t } from '../i18n';
import EntryShortcuts from './EntryShortcuts.vue';

const props = defineProps<{
  editEvent: DoseEvent | null;
  copyEvent: DoseEvent | null;
  initialDraft?: Entry[] | null;
  existingEvents: DoseEvent[];
  favorites: Entry[][];
  gelProducts?: GelProduct[];
  storageError: boolean;
}>();
const emit = defineEmits<{ close: []; save: [events: DoseEvent[]]; favorites: [groups: Entry[][]] }>();

const ROUTE_LIST = ['sublingual', 'oral', 'gel', 'injection', 'patchApply', 'patchRemove'] as const;
const routeIcons = { sublingual: Timer, oral: Pill, gel: Droplets, injection: Syringe, patchApply: Square, patchRemove: Scissors };
const PATCH_WEAR_PRESETS = [24, 48, 72, 84, 168] as const;

const dialog = ref<HTMLDialogElement>();
const editor = ref<HTMLElement>();
const editing = props.editEvent;
const now = ref(Date.now());
const history = props.existingEvents.filter(e => e.timeH <= now.value / 3600000).sort((a, b) => b.timeH - a.timeH);
const recent = recentEntries(history, now.value / 3600000);
const initialRows: Entry[] = props.initialDraft?.length
  ? props.initialDraft.map(r => ({ ...r, extras: { ...r.extras } }))
  : (() => {
      const source = editing ?? props.copyEvent ?? recent[0] ?? presets[0];
      const base = template(source);
      if (editing?.extras?.patchRemovalFor) base.extras.patchRemovalFor = editing.extras.patchRemovalFor;
      if (editing?.extras?.note) base.extras.note = editing.extras.note;
      if (base.route === 'patchApply' && base.extras.plannedWearHours === undefined) {
        base.extras.plannedWearHours = DEFAULT_PATCH_WEAR_HOURS;
      }
      return [{ ...base, extras: { ...base.extras } }];
    })();
const originalSnapshot = JSON.stringify(initialRows);
const original = { ...initialRows[0], extras: { ...initialRows[0].extras } };
const rows = ref<Entry[]>(initialRows);
const active = ref(0);
const row = computed(() => rows.value[active.value]);
const weight = ref(editing?.weightKG ?? history[0]?.weightKG ?? 60);
const initialWeight = weight.value;
const weightOpen = ref(false);
const initialDate = local(editing ? timeHToDate(editing.timeH) : new Date());
const day = ref(initialDate.slice(0, 10));
const clock = ref(initialDate.slice(11));
const timestamp = computed(() => day.value + 'T' + clock.value);
const timeH = computed(() => {
  if (editing && timestamp.value === initialDate) return editing.timeH;
  const date = new Date(timestamp.value);
  return local(date) === timestamp.value ? date.getTime() / 3600000 : NaN;
});
const future = computed(() => timeH.value > now.value / 3600000);

function setNow() {
  error.value = undefined;
  now.value = Date.now();
  const date = local(new Date(now.value));
  day.value = date.slice(0, 10);
  clock.value = date.slice(11);
}

const changed = computed(() =>
  JSON.stringify(rows.value) !== originalSnapshot ||
  timestamp.value !== initialDate ||
  weight.value !== initialWeight
);
const busy = ref(false);

async function close() {
  if (busy.value) return;
  if (changed.value) {
    const ok = await askConfirm({
      message: t('entry.discard'),
      confirmLabel: t('entry.discardOk'),
      destructive: true,
    });
    if (!ok) return;
  }
  emit('close');
}

// Track pointerdown+pointerup outside dialog so text-selection drags never trigger close
let pressedOutside = false;
function isOutsideDialog(e: PointerEvent) {
  const el = dialog.value;
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}
function onPointerDown(e: PointerEvent) {
  pressedOutside = isOutsideDialog(e);
}
function onPointerUp(e: PointerEvent) {
  // Wait until this press is over, or native light dismiss closes the confirmation it opens.
  if (pressedOutside && isOutsideDialog(e)) setTimeout(close);
  pressedOutside = false;
}

let timer: number;
function resize() {
  const view = window.visualViewport;
  if (dialog.value && view) {
    dialog.value.style.setProperty('--vh', view.height + 'px');
    dialog.value.style.setProperty('--top', view.offsetTop + 'px');
  }
}

onMounted(() => {
  resize();
  dialog.value?.showModal();
  timer = window.setInterval(() => { now.value = Date.now(); }, 10000);
  window.visualViewport?.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('scroll', resize);
});
onUnmounted(() => {
  clearInterval(timer);
  window.visualViewport?.removeEventListener('resize', resize);
  window.visualViewport?.removeEventListener('scroll', resize);
});

function keyboard(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.isComposing) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'SUMMARY' || tag === 'TEXTAREA') return;
  e.preventDefault();
  (e.target as HTMLElement)?.blur();
}

const error = ref<{ field: string; message: string }>();
function fail(field: string, message: string, index = active.value) {
  active.value = index;
  if (field === 'weight') weightOpen.value = true;
  error.value = { field, message };
  nextTick(() => {
    const el = dialog.value?.querySelector<HTMLElement>('[data-field="' + field + '"]');
    el?.scrollIntoView({ block: 'center' });
    el?.querySelector<HTMLElement>('input,select,button')?.focus({ preventScroll: true });
  });
}

function focusRow(index: number) {
  active.value = index;
  error.value = undefined;
  nextTick(() => editor.value?.scrollIntoView({ block: 'nearest' }));
}

async function pick(items: Entry[]) {
  const group = items.map(template);
  if (group.length > 1) {
    if (rows.value.length > 1 || changed.value) {
      const ok = await askConfirm({
        message: t('entry.replaceSet'),
        confirmLabel: t('nav.confirmOk'),
        destructive: false,
      });
      if (!ok) return;
    }
    rows.value = group;
    focusRow(0);
  } else {
    if (row.value.extras.note) group[0].extras.note = row.value.extras.note;
    rows.value[active.value] = group[0];
    error.value = undefined;
  }
}

function changeDrug(route: string, ester?: string) {
  const current = row.value;
  if (
    current.route === route &&
    (!ester || current.ester === ester) &&
    (current.doseMG !== 0 || route === 'patchRemove' || route === 'patchApply')
  ) return;
  const match = (r: Entry) => r.route === route && (!ester || r.ester === ester);
  const prior = recent.find(match) ?? presets.find(match);
  const next = prior ? template(prior) : entry(route, ester ?? ROUTE_ALLOWED_ESTERS[route][0], 0);
  if (next.route === 'patchApply' && next.extras.plannedWearHours === undefined) {
    next.extras.plannedWearHours = DEFAULT_PATCH_WEAR_HOURS;
  }
  if (current.extras.note) next.extras.note = current.extras.note;
  if (route === 'sublingual' && current.route === route) {
    next.extras = { ...current.extras };
  }
  rows.value[active.value] = next;
  error.value = undefined;
}

const allowedEsters = computed(() => ROUTE_ALLOWED_ESTERS[row.value.route] ?? []);

function add(item?: Entry) {
  rows.value.push(item ?? entry('oral', 'EV', 0));
  focusRow(rows.value.length - 1);
}

function drop(index: number) {
  rows.value.splice(index, 1);
  focusRow(Math.min(active.value - Number(index < active.value), rows.value.length - 1));
}

const patches = computed(() => activePatches(props.existingEvents, timeH.value, editing?.id));
watch(timeH, () => {
  if (!Number.isFinite(timeH.value)) return;
  for (const item of rows.value) {
    if (item.route === 'patchRemove' && !patches.value.some(p => getPatchInstanceId(p) === item.extras.patchRemovalFor)) {
      delete item.extras.patchRemovalFor;
    }
  }
});

function elapsed(e: DoseEvent) {
  const minutes = Math.floor((timeH.value - e.timeH) * 60 + 1e-6);
  return t('entry.elapsed', { h: Math.floor(minutes / 60), m: minutes % 60 });
}

function exchange() {
  const patch = patches.value.find(p => getPatchInstanceId(p) === row.value.extras.patchRemovalFor);
  if (patch) add(template(patch));
}

const rate = computed(() => row.value.route === 'patchApply' && row.value.extras.releaseRateUGPerDay !== undefined);
const amount = computed({
  get: () => rate.value ? row.value.extras.releaseRateUGPerDay! : row.value.doseMG,
  set: (v: number) => {
    if (rate.value) row.value.extras.releaseRateUGPerDay = v;
    else row.value.doseMG = v;
  },
});

const amountStep = computed(() => {
  if (rate.value) return 12.5;
  const { route, ester } = row.value;
  if (ester === 'CPA') return 6.25;
  if (route === 'injection') return ester === 'EU' ? 10 : 1;
  if (route === 'oral') return 0.5;
  return 0.25;
});

const doseWarning = computed(() => {
  const val = Number(amount.value);
  if (!Number.isFinite(val) || val <= 0) return '';
  if (rate.value) {
    return val > 300 ? t('entry.highDoseWarning', { v: `${val} µg/day` }) : '';
  }
  const { route, ester } = row.value;
  if (ester === 'CPA' && val > 50) return t('entry.highDoseWarning', { v: `${val} mg` });
  if ((route === 'sublingual' || route === 'oral') && ester !== 'CPA' && val > 10)
    return t('entry.highDoseWarning', { v: `${val} mg` });
  if (route === 'gel' && val > 10) return t('entry.highDoseWarning', { v: `${val} mg` });
  if (route === 'injection' && ester !== 'EU' && val > 40) return t('entry.highDoseWarning', { v: `${val} mg` });
  if (route === 'injection' && ester === 'EU' && val > 200) return t('entry.highDoseWarning', { v: `${val} mg` });
  return '';
});

const plannedWearHours = computed({
  get: () => row.value.extras.plannedWearHours ?? DEFAULT_PATCH_WEAR_HOURS,
  set: (v: number) => {
    row.value.extras.plannedWearHours = v;
  },
});

function validWear(hours = DEFAULT_PATCH_WEAR_HOURS) {
  return Number.isFinite(hours) && hours >= 1 && Number.isFinite(timeHToDate(timeH.value + hours).getTime());
}

const plannedDueText = computed(() => {
  if (!validWear(plannedWearHours.value)) return '';
  return formatTimeH(timeH.value + plannedWearHours.value, 'MM-dd HH:mm');
});

// Gel product calculator
const allGelProducts = computed<GelProduct[]>(() => [
  ...(props.gelProducts ?? []),
  ...BUILTIN_GEL_PRODUCTS,
]);
const selectedGelProductId = ref<string>(allGelProducts.value[0]?.id ?? '');
const gelPumpCount = ref<number>(2);
const selectedGelProduct = computed(() =>
  allGelProducts.value.find((g) => g.id === selectedGelProductId.value) ?? allGelProducts.value[0]
);
const validGelCount = computed(() => gelPumpCount.value >= 0.5 && Number.isInteger(gelPumpCount.value * 2));
function applyGelProduct(units = gelPumpCount.value) {
  const prod = selectedGelProduct.value;
  if (!prod) return;
  if (!validGelCount.value) return;
  const n = units;
  gelPumpCount.value = n;
  row.value.doseMG = Number((prod.mgPerUnit * n).toFixed(4));
  if (prod.defaultSite !== undefined) row.value.extras.gelSite = prod.defaultSite;
  if (prod.defaultAreaCm2 !== undefined) row.value.extras.areaCm2 = prod.defaultAreaCm2;
  error.value = undefined;
}

// Injection syringe calculator
const vialConcMgMl = ref<number>(10);
const syringeVolumeMl = computed(() => {
  const conc = Number(vialConcMgMl.value);
  const dose = Number(amount.value);
  if (!Number.isFinite(conc) || conc <= 0 || !Number.isFinite(dose) || dose <= 0) return null;
  const ml = dose / conc;
  return { ml, units100: ml * 100 };
});
function setDoseFromMl(rawMl: number) {
  const conc = Number(vialConcMgMl.value);
  if (Number.isFinite(conc) && conc > 0 && Number.isFinite(rawMl) && rawMl >= 0) {
    amount.value = Number((rawMl * conc).toFixed(4));
    error.value = undefined;
  }
}

const INJECTION_SITE_NOTES = ['entry.noteLeftGlute', 'entry.noteRightGlute', 'entry.noteLeftThigh', 'entry.noteRightThigh', 'entry.noteLeftArm', 'entry.noteRightArm'] as const;
const PATCH_SITE_NOTES = ['entry.noteLeftAbdomen', 'entry.noteRightAbdomen', 'entry.noteLeftGlute', 'entry.noteRightGlute'] as const;

const noteSuggestions = computed(() => {
  if (row.value.route === 'injection') return INJECTION_SITE_NOTES.map((k) => t(k));
  if (row.value.route === 'patchApply') return PATCH_SITE_NOTES.map((k) => t(k));
  return [];
});

const noteSite = computed(() => noteSuggestions.value.find(site =>
  row.value.extras.note === site || row.value.extras.note?.startsWith(site + ' ')
));

function toggleNoteSite(site: string) {
  const note = row.value.extras.note ?? '';
  const rest = noteSite.value ? note.slice(noteSite.value.length).trimStart() : note;
  row.value.extras.note = noteSite.value === site ? rest : [site, rest].filter(Boolean).join(' ');
}

const sublingualHints = ['entry.holdQuickHint', 'entry.holdCasualHint', 'entry.holdNormalHint', 'entry.holdStrictHint'] as const;
const siteHints = ['entry.siteArmHint', 'entry.siteThighHint', 'entry.siteScrotalHint'] as const;

const previousAmounts = computed(() =>
  [...new Set(
    recent
      .filter(r => r.route === row.value.route && r.ester === row.value.ester && !!r.extras.releaseRateUGPerDay === rate.value)
      .map(r => r.extras.releaseRateUGPerDay ?? r.doseMG)
  )].filter(a => a !== amount.value).slice(0, 3)
);

function step(delta: number) {
  error.value = undefined;
  amount.value = Math.max(0, Number((Number(amount.value || 0) + delta * amountStep.value).toFixed(6)));
}

const summary = computed(() => {
  const prefix = rows.value.length > 1 ? (active.value + 1) + '/' + rows.value.length + ' · ' : '';
  return prefix + (day.value && clock.value ? day.value.slice(5) + ' ' + clock.value + ' · ' : '') + describe(row.value);
});

function setTier(index: number) {
  delete row.value.extras.sublingualTheta;
  row.value.extras.sublingualTier = index;
}

function setSite(index: number) {
  if (row.value.extras.gelSite === index) return;
  error.value = undefined;
  row.value.extras.gelSite = index;
  row.value.extras.areaCm2 = index === 2 ? 50 : 750;
}

const favorite = computed(() => rows.value.map(template));
const favoriteKey = computed(() => JSON.stringify(favorite.value));
const starred = computed(() => props.favorites.some(g => JSON.stringify(g) === favoriteKey.value));

function validate(asFavorite = false) {
  if (!asFavorite && !Number.isFinite(timeH.value)) return fail('time', t('events.invalidTime'));
  const taken = new Set<string>();
  for (const [i, r] of rows.value.entries()) {
    if (r.route === 'patchRemove') {
      if (asFavorite) continue;
      const id = r.extras.patchRemovalFor;
      const patch = patches.value.find(p => getPatchInstanceId(p) === id);
      if (!patch || !id) return fail('target', t('entry.select'), i);
      if (taken.has(id)) return fail('target', t('entry.inUse'), i);
      taken.add(id);
      const removal = findPatchRemoval(patch, props.existingEvents.filter(e => e.id !== editing?.id));
      if (removal?.extras?.patchRemovalFor) return fail('target', t('entry.conflict'), i);
    } else {
      if (r.route === 'patchApply' && !validWear(r.extras.plannedWearHours))
        return fail('wear', t('entry.invalidWear'), i);
      const release = r.extras.releaseRateUGPerDay;
      const value = release ?? r.doseMG;
      if (!Number.isFinite(value) || value <= 0) return fail('amount', t(release !== undefined ? 'events.invalidRate' : 'events.invalidDose'), i);
      if (r.route === 'gel' && !(Number.isFinite(r.extras.areaCm2) && r.extras.areaCm2! > 0))
        return fail('area', t('events.invalidArea'), i);
    }
  }
  if (!asFavorite && (!Number.isFinite(weight.value) || weight.value < 20 || weight.value > 300))
    return fail('weight', t('events.invalidWeight'));
  return true;
}

function toggleStar() {
  if (starred.value) {
    emit('favorites', props.favorites.filter(g => JSON.stringify(g) !== favoriteKey.value));
  } else if (validate(true)) {
    emit('favorites', [...props.favorites, favorite.value]);
  }
}

async function submit() {
  if (busy.value || !validate()) return;
  if (editing && normalizeRoute(editing.route) === 'patchApply') {
    const removal = findPatchRemoval(editing, props.existingEvents);
    if (removal && (row.value.route !== 'patchApply' || removal.timeH < timeH.value))
      return fail('route', t('entry.linked'));
  }
  const batch = rows.value.map(r => makeEvent(r, timeH.value, weight.value, editing ?? undefined));
  if (duplicateExists(props.existingEvents, batch)) {
    const ok = await askConfirm({
      message: t('entry.duplicate'),
      confirmLabel: t('events.save'),
      destructive: false,
    });
    if (!ok) return;
  }
  busy.value = true;
  emit('save', batch);
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      closedby="closerequest"
      aria-labelledby="entry-heading"
      class="dose-dialog"
      @cancel.prevent="close"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @keydown="keyboard"
      @input="error = undefined"
    >
      <form novalidate class="sheet" aria-labelledby="entry-heading" @submit.prevent="submit">
        <header class="bar">
          <div class="min-w-0">
            <h1 id="entry-heading" class="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              {{ t(editing ? 'events.editTitle' : 'entry.add') }}
              <span v-if="future" class="badge">{{ t('entry.pending') }}</span>
              <span v-if="editing && changed" class="badge">{{ t('entry.modified') }}</span>
            </h1>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate tabular-nums" :title="summary">{{ summary }}</p>
          </div>
          <div class="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              class="header-icon"
              :aria-pressed="starred"
              :aria-label="t(starred ? 'entry.unstar' : 'entry.star')"
              :title="t(starred ? 'entry.unstar' : 'entry.star')"
              @click="toggleStar"
            >
              <Star class="w-[18px] h-[18px]" :class="starred ? 'text-amber-500 fill-current' : 'text-slate-400'" aria-hidden="true" />
            </button>
            <button type="button" class="header-icon" :aria-label="t('entry.close')" @click="close">
              <X class="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div class="body">
          <EntryShortcuts
            v-if="!editing"
            :rows="rows"
            :active="active"
            :favorites="favorites"
            :recent="recent"
            @pick="pick"
            @favorites="emit('favorites', $event)"
          />
          <p v-if="storageError" role="alert">{{ t('entry.noSave') }}</p>

          <!-- Batch list (shown only when adding 2+ entries at once) -->
          <section v-if="rows.length > 1" class="space-y-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
            <p class="hint">{{ t('entry.batchHint') }}</p>
            <div class="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              <div v-for="(item, i) in rows" :key="i" class="flex items-center gap-1 pr-1" :class="active === i ? 'bg-pink-50/70 dark:bg-pink-950/30' : 'bg-white dark:bg-slate-900'">
                <button
                  type="button"
                  :aria-pressed="active === i"
                  class="flex-1 text-left px-3 min-h-10 text-xs font-medium truncate"
                  :class="active === i ? 'text-pink-700 dark:text-pink-200 font-semibold' : 'text-slate-700 dark:text-slate-300'"
                  @click="focusRow(i)"
                >{{ i + 1 }} · {{ describe(item) }}</button>
                <button type="button" class="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40" :aria-label="t('entry.remove')" @click="drop(i)">
                  <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>

          <!-- Time -->
          <section class="field-group" data-field="time" :class="{ modified: editing && timestamp !== initialDate }">
            <label for="entry-date" class="field-label block mb-1.5">{{ t('events.time') }}</label>
            <div class="time-grid">
              <input id="entry-date" name="date" type="date" :aria-label="t('entry.date')" v-model="day" class="field-input tabular-nums" />
              <input id="entry-clock" name="clock" type="time" :aria-label="t('entry.clock')" v-model="clock" class="field-input tabular-nums" />
              <button type="button" class="now-btn" @click="setNow">
                <Clock3 class="w-4 h-4 hidden sm:block" aria-hidden="true" />{{ t('entry.now') }}
              </button>
            </div>
            <p v-if="error?.field === 'time'" role="alert">{{ error.message }}</p>
          </section>

          <!-- Active entry fields -->
          <div ref="editor" class="editor-card space-y-4">
            <div class="space-y-4">
              <fieldset class="field-group" data-field="route" :class="{ modified: editing && original.route !== row.route }">
                <legend class="field-label mb-1.5">{{ t('events.route') }}</legend>
                <div class="route-grid">
                  <button v-for="r in ROUTE_LIST" :key="r" type="button"
                    :aria-pressed="row.route === r" @click="changeDrug(r)">
                    <component :is="routeIcons[r]" class="w-4 h-4" aria-hidden="true" />
                    {{ routeLabel(r) }}
                  </button>
                </div>
                <p v-if="error?.field === 'route'" role="alert">{{ error.message }}</p>
              </fieldset>

            </div>

            <fieldset v-if="allowedEsters.length > 1" class="field-group" :class="{ modified: editing && original.ester !== row.ester }">
              <legend class="field-label mb-1.5">
                {{ t('entry.drug') }}
                <span class="font-normal text-slate-400 dark:text-slate-500 ml-1">{{ ESTER_LABELS[row.ester].full }}</span>
              </legend>
              <div class="seg-track">
                <label v-for="drug in allowedEsters" :key="drug" class="seg-option">
                  <input
                    type="radio"
                    name="entry-ester"
                    :value="drug"
                    :checked="row.ester === drug"
                    @change="changeDrug(row.route, drug)"
                    class="visually-hidden"
                  />
                  <span>{{ drug }}</span>
                </label>
              </div>
            </fieldset>
            <p v-else-if="allowedEsters.length === 1 && row.route !== 'patchRemove'" class="hint -mt-2">
              {{ t('entry.drug') }} · {{ row.ester }} ({{ ESTER_LABELS[row.ester].full }})
            </p>

            <!-- Amount / release rate -->
            <section
              v-if="row.route !== 'patchRemove'"
              class="field-group"
              data-field="amount"
              :class="{ modified: editing && amount !== (original.extras.releaseRateUGPerDay ?? original.doseMG) }"
            >
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <label for="amount" class="field-label">{{ t(rate ? 'entry.rate' : 'entry.amount') }}</label>
                <div v-if="previousAmounts.length" class="recent-values">
                  <span>{{ t('entry.recentDose') }}</span>
                  <button
                    v-for="a in previousAmounts"
                    :key="a"
                    type="button"
                    class="tabular-nums"
                    @click="amount = a; error = undefined"
                  >{{ a }}</button>
                </div>
              </div>
              <div class="stepper">
                <button type="button" class="stepper-btn" :aria-label="t('entry.less')" @click="step(-1)">
                  <Minus class="w-4 h-4" aria-hidden="true" />
                </button>
                <div class="relative flex-1 min-w-0">
                  <input
                    id="amount"
                    name="amount"
                    :aria-invalid="error?.field === 'amount' || undefined"
                    @focus="($event.target as HTMLInputElement).select()"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    step="any"
                    v-model.number="amount"
                    class="stepper-input tabular-nums"
                  />
                  <span class="unit-suffix">{{ rate ? 'µg/day' : 'mg' }}</span>
                </div>
                <button type="button" class="stepper-btn" :aria-label="t('entry.plus')" @click="step(1)">
                  <Plus class="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <p v-if="error?.field === 'amount'" role="alert">{{ error.message }}</p>
              <p v-else-if="doseWarning" class="mt-2 flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900 rounded-xl px-3 py-2">
                <AlertTriangle class="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{{ doseWarning }}</span>
              </p>
            </section>

            <!-- Patch removal target -->
            <section v-else class="field-group" data-field="target" :class="{ modified: editing && original.extras.patchRemovalFor !== row.extras.patchRemovalFor }">
              <div class="field-label mb-1.5">{{ t('entry.target') }}</div>
              <div class="space-y-1.5">
                <button
                  v-for="p in patches"
                  :key="p.id"
                  type="button"
                  class="radio-row"
                  :aria-pressed="row.extras.patchRemovalFor === getPatchInstanceId(p)"
                  @click="row.extras.patchRemovalFor = getPatchInstanceId(p); error = undefined"
                >
                  <span class="block font-semibold text-slate-800 dark:text-slate-100">{{ formatTimeH(p.timeH) }} · {{ describe(template(p)) }}</span>
                  <span class="block text-xs font-normal text-slate-500 dark:text-slate-400">{{ elapsed(p) }}<template v-if="patches.length > 1"> · #{{ getPatchInstanceId(p).slice(-6) }}</template></span>
                </button>
                <span v-if="!patches.length" class="hint block">{{ t('entry.none') }}</span>
                <button
                  v-if="!editing && patches.some(p => getPatchInstanceId(p) === row.extras.patchRemovalFor)"
                  type="button"
                  class="text-link inline-flex items-center gap-1 pt-0.5"
                  @click="exchange"
                >＋ {{ t('entry.exchange') }}</button>
              </div>
              <p v-if="error?.field === 'target'" role="alert">{{ error.message }}</p>
            </section>

            <!-- Patch wear duration -->
            <section v-if="row.route === 'patchApply'" class="field-group" data-field="wear" :class="{ modified: editing && original.extras.plannedWearHours !== row.extras.plannedWearHours }">
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <label for="planned-wear" class="field-label">{{ t('patch.plannedLabel') }}</label>
                <span v-if="plannedDueText" class="hint tabular-nums">{{ t('patch.dueAt', { time: plannedDueText }) }}</span>
              </div>
              <input
                id="planned-wear"
                name="plannedWearHours"
                type="number"
                inputmode="decimal"
                min="1"
                step="any"
                v-model.number="plannedWearHours"
                class="field-input tabular-nums"
              />
              <div class="quick-options">
                <button v-for="h in PATCH_WEAR_PRESETS.filter(h => h !== plannedWearHours)" :key="h"
                  type="button" @click="plannedWearHours = h; error = undefined">{{ h }} h</button>
              </div>
              <p v-if="error?.field === 'wear'" role="alert">{{ error.message }}</p>
            </section>

            <!-- Sublingual hold duration (segmented radio) -->
            <fieldset v-if="row.route === 'sublingual'" class="field-group" :class="{ modified: editing && original.extras.sublingualTier !== row.extras.sublingualTier }">
              <legend class="field-label mb-1.5">
                {{ t('entry.hold') }}
                <span v-if="row.extras.sublingualTheta != null" class="hint ml-1">θ={{ row.extras.sublingualTheta }}</span>
              </legend>
              <div class="seg-track">
                <label v-for="(n, i) in durations" :key="n" class="seg-option">
                  <input
                    type="radio"
                    name="sublingual-tier"
                    :value="i"
                    :checked="row.extras.sublingualTier === i && row.extras.sublingualTheta == null"
                    @change="setTier(i)"
                    class="visually-hidden"
                  />
                  <span>{{ t('entry.minutes', { n }) }}</span>
                </label>
              </div>
              <p v-if="row.extras.sublingualTheta == null" class="hint mt-1.5">{{ t(sublingualHints[row.extras.sublingualTier ?? 2]) }}</p>
            </fieldset>

            <!-- Gel options -->
            <template v-if="row.route === 'gel'">
              <fieldset class="field-group" :class="{ modified: editing && original.extras.gelSite !== row.extras.gelSite }">
                <legend class="field-label mb-1.5">{{ t('entry.site') }}</legend>
                <div class="seg-track">
                  <label v-for="(key, i) in sites" :key="key" class="seg-option">
                    <input
                      type="radio"
                      name="gel-site"
                      :value="i"
                      :checked="row.extras.gelSite === i"
                      @change="setSite(i)"
                      class="visually-hidden"
                    />
                    <span>{{ t(key) }}</span>
                  </label>
                </div>
                <p class="hint mt-1.5">{{ t(siteHints[Number(row.extras.gelSite) || 0]) }}</p>
              </fieldset>

              <div class="space-y-3">
                <section class="field-group" data-field="area" :class="{ modified: editing && original.extras.areaCm2 !== row.extras.areaCm2 }">
                  <label for="area" class="field-label block mb-1.5">{{ t('events.area') }}</label>
                  <input id="area" name="area" type="number" inputmode="decimal" v-model.number="row.extras.areaCm2" step="any" class="field-input tabular-nums" />
                  <p v-if="error?.field === 'area'" role="alert">{{ error.message }}</p>
                </section>

                <details class="disclosure-card rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                  <summary class="flex items-center justify-between gap-2 px-3 min-h-10 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span class="flex items-center gap-1.5"><Droplets class="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" /> {{ t('calc.gelTitle') }}</span>
                    <ChevronDown class="disclosure-chevron w-4 h-4 text-slate-400" aria-hidden="true" />
                  </summary>
                  <div class="px-3 pb-3 pt-1 space-y-2 border-t border-slate-100 dark:border-slate-800">
                    <fieldset>
                      <legend class="field-label py-1">{{ t('calc.gelProduct') }}</legend>
                      <div class="grid sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto p-1">
                        <label v-for="p in allGelProducts" :key="p.id" class="product-option">
                          <input type="radio" name="gel-product" v-model="selectedGelProductId" :value="p.id" class="accent-pink-600 shrink-0" />
                          <span class="min-w-0 break-words">{{ p.name }}
                            <span class="hint block">{{ p.mgPerUnit }} mg / {{ p.unitLabel }}</span>
                          </span>
                        </label>
                      </div>
                    </fieldset>
                    <div class="flex items-center gap-2">
                      <input
                        v-model.number="gelPumpCount"
                        type="number"
                        min="0.5"
                        step="0.5"
                        inputmode="decimal"
                        :aria-label="selectedGelProduct?.unitLabel || 'count'"
                        class="field-input text-center tabular-nums"
                      />
                      <span class="hint break-all">{{ selectedGelProduct?.unitLabel }}</span>
                      <button type="button" :disabled="!validGelCount" class="text-link whitespace-nowrap shrink-0 px-2 disabled:opacity-40" @click="applyGelProduct(gelPumpCount)">
                        <template v-if="validGelCount && selectedGelProduct">{{ Number((selectedGelProduct.mgPerUnit * gelPumpCount).toFixed(4)) }} mg · </template>{{ t('calc.applyGel') }}
                      </button>
                    </div>
                  </div>
                </details>
              </div>
            </template>

            <!-- Injection syringe calculator (disclosure) -->
            <details v-if="row.route === 'injection'" class="disclosure-card rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <summary class="flex items-center justify-between gap-2 px-3.5 min-h-11 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span class="flex items-center gap-1.5"><Syringe class="w-3.5 h-3.5 text-violet-500" aria-hidden="true" /> {{ t('calc.syringeTitle') }}</span>
                <ChevronDown class="disclosure-chevron w-4 h-4 text-slate-400" aria-hidden="true" />
              </summary>
              <div class="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-slate-100 dark:border-slate-800">
                <div class="grid grid-cols-2 gap-2.5">
                  <label class="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {{ t('calc.concInput') }}
                    <input v-model.number="vialConcMgMl" type="number" min="0" step="any" inputmode="decimal" class="field-input mt-1 tabular-nums" />
                  </label>
                  <label class="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {{ t('calc.volInput') }}
                    <input
                      :value="syringeVolumeMl ? Number(syringeVolumeMl.ml.toFixed(3)) : ''"
                      @change="setDoseFromMl(Number(($event.target as HTMLInputElement).value))"
                      type="number"
                      min="0"
                      step="any"
                      inputmode="decimal"
                      class="field-input mt-1 tabular-nums"
                    />
                  </label>
                </div>
                <div class="quick-options">
                  <button v-for="c in [5, 10, 20, 40].filter(c => c !== vialConcMgMl)" :key="c"
                    type="button" @click="vialConcMgMl = c">{{ c }} mg/mL</button>
                </div>
                <p v-if="syringeVolumeMl" class="text-xs font-semibold text-violet-700 dark:text-violet-300 tabular-nums">
                  {{ t('calc.syringeResult', { units: syringeVolumeMl.units100.toFixed(1) }) }}
                </p>
              </div>
            </details>

            <!-- Note -->
            <section class="field-group">
              <label for="dose-note" class="field-label block mb-1.5">{{ t('entry.noteLabel') }}</label>
              <input
                id="dose-note"
                name="note"
                type="text"
                autocomplete="off"
                v-model="row.extras.note"
                :placeholder="t('entry.notePlaceholder')"
                class="field-input"
              />
              <div v-if="noteSuggestions.length" class="quick-options">
                <button v-for="site in noteSuggestions" :key="site" type="button"
                  :aria-pressed="noteSite === site" @click="toggleNoteSite(site)">{{ site }}</button>
              </div>
            </section>
          </div>

          <!-- Secondary options row: add another drug & weight disclosure -->
          <div class="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <details
              data-field="weight"
              :open="weightOpen"
              @toggle="weightOpen = ($event.target as HTMLDetailsElement).open"
              class="disclosure-card"
              :class="{ modified: editing && weight !== initialWeight }"
            >
              <summary class="flex items-center justify-between gap-2 min-h-10 text-xs text-slate-600 dark:text-slate-300">
                <span>{{ t('entry.weight') }} <strong v-if="!weightOpen" class="text-slate-800 dark:text-slate-100 tabular-nums">{{ weight }} kg</strong><span v-else> (kg)</span></span>
                <span class="flex items-center gap-1 text-slate-400">
                  {{ t(weightOpen ? 'nav.done' : 'entry.change') }}
                  <ChevronDown class="disclosure-chevron w-4 h-4" aria-hidden="true" />
                </span>
              </summary>
              <div class="pt-1 pb-2">
                <input
                  id="entry-weight"
                  name="weight"
                  type="number"
                  inputmode="decimal"
                  :aria-label="t('events.weightField')"
                  step="any"
                  v-model.number="weight"
                  class="field-input tabular-nums"
                />
                <p v-if="error?.field === 'weight'" role="alert">{{ error.message }}</p>
              </div>
            </details>

            <button
              v-if="!editing"
              type="button"
              class="add-row"
              @click="add()"
            >
              <Plus class="w-3.5 h-3.5" aria-hidden="true" />
              {{ t('entry.extra') }}
            </button>
          </div>
        </div>

        <footer class="bar">
          <button type="button" class="cancel-btn" @click="close">{{ t('events.cancel') }}</button>
          <button type="submit" class="primary" :disabled="busy">
            <Check class="w-4 h-4" aria-hidden="true" />
            {{ future ? t('entry.future') : editing ? t('entry.editSave') : rows.length > 1 ? t('entry.batch', { n: rows.length }) : t('events.save') }}
          </button>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style>
.dose-dialog {
  @apply bg-transparent text-slate-800 dark:text-slate-100 w-full max-w-xl p-0;
  --vh: 100dvh;
  position: fixed;
  top: var(--top, 0px);
  bottom: auto;
  margin: 0 auto;
  max-height: var(--vh);
  transform: translateY(calc(var(--vh) / 2 - 50%));
}
.dose-dialog .sheet {
  @apply bg-white dark:bg-slate-900 rounded-3xl flex flex-col overflow-hidden shadow-2xl border border-slate-200/70 dark:border-slate-800;
  max-height: calc(var(--vh) - 2rem);
}
.dose-dialog .bar {
  @apply flex shrink-0 items-center justify-between gap-3 px-4 sm:px-6 py-3 border-slate-100 dark:border-slate-800;
}
.dose-dialog header { @apply border-b; }
.dose-dialog footer {
  @apply border-t bg-white/95 dark:bg-slate-900/95;
  padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
}
.dose-dialog .body {
  @apply overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-4 bg-slate-50 dark:bg-slate-950;
}
.dose-dialog .editor-card {
  @apply rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 sm:p-4 shadow-sm;
}
.dose-dialog .field-label {
  @apply text-xs font-semibold text-slate-600 dark:text-slate-300;
}
.dose-dialog .hint {
  @apply text-xs text-slate-500 dark:text-slate-400 font-normal;
}
.dose-dialog .badge {
  @apply text-[11px] font-semibold text-pink-700 dark:text-pink-300 bg-pink-100/90 dark:bg-pink-950/70 rounded-full px-2 py-0.5;
}
.dose-dialog .header-icon {
  @apply w-10 h-10 grid place-items-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors;
}
.dose-dialog .text-link {
  @apply text-xs font-semibold text-pink-600 dark:text-pink-400 hover:text-pink-700 dark:hover:text-pink-300 hover:underline rounded transition-colors;
}
.dose-dialog .field-input {
  @apply w-full min-w-0 min-h-11 px-3 py-2 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 transition-colors focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-500/60 focus:border-pink-400;
  font-size: max(1rem, 1em);
}
.dose-dialog .field-input[type=number] { appearance: textfield; }
.dose-dialog .field-input::-webkit-inner-spin-button { appearance: none; }

.dose-dialog .time-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  gap: .5rem;
}
.dose-dialog .time-grid input { @apply px-1 sm:px-3 bg-white dark:bg-slate-800; }
.dose-dialog .now-btn, .dose-dialog .add-row {
  @apply flex items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-pink-700 dark:text-pink-300 bg-pink-50 dark:bg-pink-950/50 hover:bg-pink-100 dark:hover:bg-pink-900;
}
.dose-dialog .add-row { @apply w-full min-h-11 border border-dashed border-pink-300 dark:border-pink-800; }
.dose-dialog .route-grid { @apply grid grid-cols-3 sm:grid-cols-6 gap-1.5; }
.dose-dialog .route-grid button {
  @apply flex sm:flex-col items-center justify-center gap-1.5 py-2 min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800;
}
.dose-dialog .route-grid button[aria-pressed=true] {
  @apply border-pink-500 bg-pink-50 text-pink-700 dark:bg-pink-950 dark:text-pink-200 ring-1 ring-inset ring-pink-500;
}
.dose-dialog .recent-values { @apply flex flex-wrap justify-end gap-1 items-center text-xs text-slate-500 dark:text-slate-400; }
.dose-dialog .recent-values button { @apply rounded-lg px-2 min-h-8 bg-slate-100 dark:bg-slate-800 font-semibold hover:text-pink-600; }
.dose-dialog .field-label { @apply shrink-0; }
@media (max-width: 390px) {
  .dose-dialog .time-grid { grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); }
  .dose-dialog .now-btn { grid-column: span 2; min-height: 36px; }
}

.dose-dialog .quick-options { @apply mt-2 flex flex-wrap gap-1.5; }
.dose-dialog .quick-options button, .dose-dialog .product-option {
  @apply flex items-center justify-center gap-2 min-h-9 rounded-lg px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800;
}
.dose-dialog .product-option { @apply justify-start bg-white dark:bg-slate-900; }
.dose-dialog .quick-options button[aria-pressed=true], .dose-dialog .product-option:has(:checked) {
  @apply border-pink-400 bg-pink-50 dark:bg-pink-950 text-pink-700 dark:text-pink-200;
}

/* Amount stepper */
.dose-dialog .stepper {
  @apply flex items-center rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 overflow-hidden focus-within:ring-2 focus-within:ring-pink-500/60 focus-within:border-pink-400 focus-within:bg-white dark:focus-within:bg-slate-800 transition-colors;
}
.dose-dialog .stepper-btn {
  @apply w-12 h-12 shrink-0 grid place-items-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/70 hover:text-slate-900 dark:hover:text-white transition-colors;
}
.dose-dialog .stepper-input {
  @apply w-full min-w-0 h-12 bg-transparent border-0 text-center font-bold text-slate-900 dark:text-slate-100 focus:outline-none;
  padding-inline-end: 3.75rem;
  font-size: 1.25rem;
  appearance: textfield;
}
.dose-dialog .stepper-input::-webkit-inner-spin-button { appearance: none; }
.dose-dialog .unit-suffix {
  @apply absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 dark:text-slate-400 pointer-events-none;
}

/* Segmented radio control (1 track, zero button clutter) */
.dose-dialog .seg-track {
  @apply flex items-center gap-0.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90;
}
.dose-dialog .seg-option {
  @apply flex-1 min-w-0 cursor-pointer;
}
.dose-dialog .seg-option > span {
  @apply flex items-center justify-center min-h-9 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 transition-all text-center leading-tight;
}
.dose-dialog .seg-option > input:checked + span {
  @apply bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-semibold shadow-sm;
}
.dose-dialog .seg-option > input:focus-visible + span {
  @apply outline outline-2 outline-offset-1 outline-pink-500;
}

/* Patch target radio row */
.dose-dialog .radio-row {
  @apply w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/40 text-xs transition-colors hover:bg-slate-100 dark:hover:bg-slate-800;
}
.dose-dialog .radio-row[aria-pressed="true"] {
  @apply bg-pink-50 dark:bg-pink-950/50 border-pink-400 dark:border-pink-700 ring-1 ring-inset ring-pink-400/50;
}

.dose-dialog .visually-hidden {
  position: absolute;
  clip-path: inset(50%);
  overflow: hidden;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  white-space: nowrap;
}

.dose-dialog .cancel-btn {
  @apply min-h-11 px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors;
}
.dose-dialog .primary {
  @apply flex items-center justify-center gap-2 flex-1 min-h-11 px-4 rounded-xl bg-pink-600 hover:bg-pink-700 text-sm font-bold text-white shadow-sm transition-colors disabled:opacity-60;
}
.dose-dialog :focus-visible { @apply outline outline-2 outline-offset-1 outline-pink-500; }
.dose-dialog .modified { @apply border-l-2 border-pink-500 pl-2.5; }
.dose-dialog [role=alert] { @apply mt-1 text-xs font-medium text-red-600 dark:text-red-400; }
@media (max-width: 639px) {
  .dose-dialog { transform: translateY(calc(var(--vh) - 100%)); }
  .dose-dialog .sheet { @apply rounded-b-none border-x-0 border-b-0; max-height: calc(var(--vh) - 0.5rem); }
}
</style>
