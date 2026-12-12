<script setup lang="ts">
import { computed, nextTick, watch, onMounted, onUnmounted, ref } from 'vue';
import { Check, ChevronDown, Minus, Plus, Star, Trash2, X } from 'lucide-vue-next';
import type { DoseEvent } from '../types';
import { ROUTE_ALLOWED_ESTERS } from '../types/routes';
import { activePatches, duplicateExists, entry, makeEvent, presets, recentEntries, template, type Entry } from '../data/doseEntry';
import { findPatchRemoval, getPatchInstanceId, normalizeRoute } from '../pk/pk_model';
import { formatDateTimeLocalInput as local, formatTimeH, timeHToDate, ESTER_LABELS } from '../utils/formatters';
import { describe, durations, routeLabel, sites } from '../utils/entryLabels';
import { t } from '../i18n';
import EntryShortcuts from './EntryShortcuts.vue';

const props = defineProps<{
  editEvent: DoseEvent | null;
  copyEvent: DoseEvent | null;
  existingEvents: DoseEvent[];
  favorites: Entry[][];
  storageError: boolean;
}>();
const emit = defineEmits<{ close: []; save: [events: DoseEvent[]]; favorites: [groups: Entry[][]] }>();
const dialog = ref<HTMLDialogElement>();
const editor = ref<HTMLElement>();
const editing = props.editEvent;
const now = ref(Date.now());
const history = props.existingEvents.filter(e => e.timeH <= now.value / 3600000).sort((a,b) => b.timeH-a.timeH);
const recent = recentEntries(history, now.value / 3600000);
const source = editing ?? props.copyEvent ?? recent[0] ?? presets[0];
const original = template(source);
if (editing?.extras?.patchRemovalFor) original.extras.patchRemovalFor = editing.extras.patchRemovalFor;
const rows = ref<Entry[]>([{ ...original, extras: { ...original.extras } }]);
const active = ref(0);
const row = computed(() => rows.value[active.value]);
const weight = ref(editing?.weightKG ?? history[0]?.weightKG ?? 60);
const initialWeight = weight.value;
const showWeight = ref(false);
const initialDate = local(editing ? timeHToDate(editing.timeH) : new Date());
const day = ref(initialDate.slice(0,10));
const clock = ref(initialDate.slice(11));
const timestamp = computed(() => day.value + 'T' + clock.value);
const timeH = computed(() => {
  if (editing && timestamp.value === initialDate) return editing.timeH;
  const date = new Date(timestamp.value);
  return local(date) === timestamp.value ? date.getTime() / 3600000 : NaN;
});
const future = computed(() => timeH.value > now.value / 3600000);
const days = ['entry.yesterday','entry.today','entry.tomorrow'] as const;
function dayAt(offset: number) {
  const d = new Date(now.value);
  d.setDate(d.getDate()+offset);
  return local(d).slice(0,10);
}
function adjust(minutes: number) {
  error.value = undefined;
  now.value = Date.now();
  const base = minutes && Number.isFinite(timeH.value) ? timeH.value * 3600000 : now.value;
  const date = local(new Date(Math.round(base) + minutes * 60000));
  day.value = date.slice(0,10);
  clock.value = date.slice(11);
}
const changed = computed(() => JSON.stringify(rows.value) !== JSON.stringify([original])
  || timestamp.value !== initialDate || weight.value !== initialWeight);
const busy = ref(false);
function close() {
  if (!busy.value && (!changed.value || confirm(t('entry.discard')))) emit('close');
}
let timer: number;
const oldOverflow = document.body.style.overflow;
const previousFocus = document.activeElement;
function resize() {
  const view = window.visualViewport;
  if (dialog.value && view) {
    dialog.value.style.setProperty('--vh', view.height + 'px');
    dialog.value.style.setProperty('--top', view.offsetTop + 'px');
  }
}
onMounted(() => {
  document.body.style.overflow = 'hidden';
  resize();
  dialog.value?.showModal();
  timer = window.setInterval(() => now.value = Date.now(), 10000);
  window.visualViewport?.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('scroll', resize);
});
onUnmounted(() => {
  document.body.style.overflow = oldOverflow;
  clearInterval(timer);
  if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
  window.visualViewport?.removeEventListener('resize', resize);
  window.visualViewport?.removeEventListener('scroll', resize);
});
function keyboard(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.isComposing || e.target instanceof HTMLButtonElement) return;
  e.preventDefault();
  if (!e.repeat) submit();
}

const error = ref<{ field: string; message: string }>();
function fail(field: string, message: string, index = active.value) {
  active.value = index;
  if (field === 'weight') showWeight.value = true;
  error.value = { field, message };
  nextTick(() => {
    const el = dialog.value?.querySelector<HTMLElement>('[data-field="' + field + '"]');
    el?.scrollIntoView({block:'center'});
    el?.querySelector<HTMLElement>('input,button')?.focus({preventScroll:true});
  });
}
function focusRow(index: number) {
  active.value = index;
  error.value = undefined;
  nextTick(() => editor.value?.scrollIntoView({block:'nearest'}));
}
function pick(items: Entry[]) {
  const group = items.map(template);
  if (group.length > 1) {
    if (rows.value.length > 1 && !confirm(t('entry.replaceSet'))) return;
    rows.value = group;
    focusRow(0);
  } else {
    rows.value[active.value] = group[0];
    error.value = undefined;
  }
}
function changeDrug(route: string, ester?: string) {
  const current = row.value;
  if (current.route === route && (!ester || current.ester === ester) &&
      (current.doseMG !== 0 || route === 'patchRemove' || route === 'patchApply')) return;
  const match = (r: Entry) => r.route === route && (!ester || r.ester === ester);
  const prior = recent.find(match) ?? presets.find(match);
  rows.value[active.value] = prior ? template(prior) : entry(route, ester ?? ROUTE_ALLOWED_ESTERS[route][0], 0);
  error.value = undefined;
}
function add(item?: Entry) {
  rows.value.push(item ?? entry('oral','EV',0));
  focusRow(rows.value.length-1);
}
function drop(index: number) {
  rows.value.splice(index,1);
  focusRow(Math.min(index,rows.value.length-1));
}
const patches = computed(() => activePatches(props.existingEvents, timeH.value, editing?.id));
watch(timeH, () => {
  for (const item of rows.value) {
    if (item.route === 'patchRemove' && !patches.value.some(p => getPatchInstanceId(p) === item.extras.patchRemovalFor)) {
      delete item.extras.patchRemovalFor;
    }
  }
});
function elapsed(e: DoseEvent) {
  const minutes = Math.floor((timeH.value-e.timeH)*60 + 1e-6);
  return t('entry.elapsed',{h:Math.floor(minutes/60),m:minutes%60});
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
  }
});
const previousAmounts = computed(() => [...new Set(recent.filter(r =>
  r.route === row.value.route && r.ester === row.value.ester && !!r.extras.releaseRateUGPerDay === rate.value
).map(r => r.extras.releaseRateUGPerDay ?? r.doseMG))].slice(0,4));
function step(delta: number) {
  error.value = undefined;
  amount.value = Math.max(0, Number((Number(amount.value || 0) + delta * (rate.value ? 1 : 0.05)).toFixed(6)));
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
const starred = computed(() => props.favorites.some(g => JSON.stringify(g) === JSON.stringify(favorite.value)));
function validate(asFavorite = false) {
  if (!asFavorite && !Number.isFinite(timeH.value)) return fail('time', t('events.invalidTime'));
  const taken = new Set<string>();
  for (const [i, r] of rows.value.entries()) {
    if (r.route === 'patchRemove') {
      if (asFavorite) continue;
      const id = r.extras.patchRemovalFor;
      const patch = patches.value.find(p => getPatchInstanceId(p) === id);
      if (!patch || !id) return fail('target', t('entry.select'),i);
      if (taken.has(id)) return fail('target',t('entry.inUse'),i);
      taken.add(id);
      const removal = findPatchRemoval(patch,props.existingEvents.filter(e => e.id !== editing?.id));
      if (removal?.extras?.patchRemovalFor) return fail('target',t('entry.conflict'),i);
    } else {
      const release = r.extras.releaseRateUGPerDay;
      const value = release ?? r.doseMG;
      if (!Number.isFinite(value) || value <= 0) return fail('amount',t(release !== undefined ? 'events.invalidRate' : 'events.invalidDose'),i);
      if (r.route === 'gel' && !(Number.isFinite(r.extras.areaCm2) && r.extras.areaCm2! > 0))
        return fail('area',t('events.invalidArea'),i);
    }
  }
  if (!asFavorite && (!Number.isFinite(weight.value) || weight.value < 20 || weight.value > 300))
    return fail('weight',t('events.invalidWeight'));
  return true;
}
function star() {
  if (!starred.value && validate(true)) emit('favorites',[...props.favorites, favorite.value]);
}
function submit() {
  if (busy.value || !validate()) return;
  if (editing && normalizeRoute(editing.route) === 'patchApply') {
    const removal = findPatchRemoval(editing, props.existingEvents);
    if (removal && (row.value.route !== 'patchApply' || removal.timeH < timeH.value))
      return fail('route',t('entry.linked'));
  }
  const batch = rows.value.map(r => makeEvent(r,timeH.value,weight.value,editing ?? undefined));
  if (duplicateExists(props.existingEvents,batch) && !confirm(t('entry.duplicate'))) return;
  busy.value = true;
  emit('save',batch);
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="entry-heading" class="dose-dialog" @cancel.prevent="close"
      @click.self="close" @keydown="keyboard" @input="error = undefined">
      <div class="sheet">
        <header class="bar">
          <div class="min-w-0">
          <h3 id="entry-heading" class="text-base font-bold flex items-center gap-2">
            {{ t(editing ? 'events.editTitle' : 'entry.add') }}
            <span v-if="future" class="badge">{{ t('entry.pending') }}</span>
            <span v-if="editing && changed" class="badge">{{ t('entry.modified') }}</span>
          </h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate" :title="summary">{{ summary }}</p>
          </div>
          <button class="square" :aria-label="t('entry.close')" @click="close"><X/></button>
        </header>
        <div class="body">
          <EntryShortcuts v-if="!editing" :rows="rows" :active="active" :favorites="favorites" :recent="recent"
            @pick="pick" @favorites="emit('favorites',$event)"/>
          <p v-if="storageError" role="alert">{{ t('entry.noSave') }}</p>

          <section data-field="time" :class="{ modified: editing && timestamp !== initialDate }">
            <div class="flex items-center justify-between gap-2">
              <h4>{{ t('events.time') }}</h4>
              <div class="flex gap-1">
                <button v-for="(key,i) in days" :key="key" class="link" :aria-pressed="day === dayAt(i-1)"
                  @click="day = dayAt(i-1); error = undefined">{{ t(key) }}</button>
              </div>
            </div>
            <div class="grid grid-cols-[1.35fr_1fr] gap-2">
              <input type="date" :aria-label="t('entry.date')" v-model="day"/>
              <input type="time" :aria-label="t('entry.clock')" v-model="clock"/>
            </div>
            <div class="flex gap-1.5 mt-1.5">
              <button v-for="offset in [-60,-15,0,15]" :key="offset" class="choice grow" @click="adjust(offset)">
                {{ offset ? (offset > 0 ? '+' : '−') + t('entry.minutes',{n: Math.abs(offset)}) : t('entry.now') }}
              </button>
            </div>
            <p v-if="error?.field === 'time'" role="alert">{{ error.message }}</p>
          </section>

          <section v-if="rows.length > 1" class="space-y-1.5">
            <div v-for="(item,i) in rows" :key="i" class="flex items-center gap-1">
              <button :aria-pressed="active === i" class="choice grow text-left" @click="focusRow(i)">
                {{ i+1 }} · {{ describe(item) }}
              </button>
              <button class="square" :aria-label="t('entry.remove')" @click="drop(i)"><Trash2/></button>
            </div>
          </section>
          <div ref="editor" class="space-y-4">
            <section data-field="route" :class="{modified: editing && original.route !== row.route}">
              <h4>{{ t('events.route') }}</h4>
              <div class="grid grid-cols-3 gap-1.5">
                <button v-for="r in ['sublingual','oral','gel','injection','patchApply','patchRemove']" :key="r"
                  class="choice" :aria-pressed="row.route === r" @click="changeDrug(r)">{{ routeLabel(r) }}</button>
              </div>
              <p v-if="error?.field === 'route'" role="alert">{{ error.message }}</p>
            </section>
            <section v-if="ROUTE_ALLOWED_ESTERS[row.route].length > 1" :class="{modified: editing && original.ester !== row.ester}">
              <h4>{{ t('entry.drug') }} <span class="hint">{{ ESTER_LABELS[row.ester].full }}</span></h4>
              <div class="flex gap-1.5">
                <button v-for="drug in ROUTE_ALLOWED_ESTERS[row.route]" :key="drug" class="choice grow"
                  :aria-pressed="row.ester === drug" :title="ESTER_LABELS[drug].full" @click="changeDrug(row.route,drug)">{{ drug }}</button>
              </div>
            </section>
            <div v-else class="hint">{{ t('entry.drug') }} · {{ row.ester }}</div>

            <section v-if="row.route !== 'patchRemove'" data-field="amount"
              :class="{modified: editing && amount !== (original.extras.releaseRateUGPerDay ?? original.doseMG)}">
              <h4><label for="amount">{{ t(rate ? 'entry.rate' : 'entry.amount') }}</label></h4>
              <div class="flex gap-2 items-center">
                <button class="square" :aria-label="t('entry.less')" @click="step(-1)"><Minus/></button>
                <div class="relative grow min-w-0">
                  <input id="amount" @focus="($event.target as HTMLInputElement).select()" type="number" inputmode="decimal" min="0" step="any" v-model.number="amount"
                    class="text-center font-bold tabular-nums" style="padding-right:3.5rem;font-size:1.2rem"/>
                  <span class="absolute right-3 top-1/2 -translate-y-1/2 text-sm pointer-events-none">{{ rate ? 'µg/day' : 'mg' }}</span>
                </div>
                <button class="square" :aria-label="t('entry.plus')" @click="step(1)"><Plus/></button>
              </div>
              <p v-if="error?.field === 'amount'" role="alert">{{ error.message }}</p>
              <div v-if="previousAmounts.length" class="flex flex-wrap items-center gap-1 mt-1">
                <span class="hint">{{ t('entry.recentDose') }}</span>
                <button v-for="a in previousAmounts" :key="a" class="link" @click="amount = a; error = undefined">{{ a }} {{ rate ? 'µg/d' : 'mg' }}</button>
              </div>
            </section>

            <section v-else data-field="target" :class="{modified: editing && original.extras.patchRemovalFor !== row.extras.patchRemovalFor}">
              <h4>{{ t('entry.target') }}</h4>
              <div class="space-y-1.5">
                <button v-for="p in patches" :key="p.id" class="choice w-full text-left"
                  :aria-pressed="row.extras.patchRemovalFor === getPatchInstanceId(p)"
                  @click="row.extras.patchRemovalFor = getPatchInstanceId(p); error = undefined">
                  {{ formatTimeH(p.timeH) }} · {{ describe(template(p)) }}
                  <span class="block font-normal">{{ elapsed(p) }} · #{{ getPatchInstanceId(p).slice(-6) }}</span>
                </button>
                <span v-if="!patches.length" class="hint">{{ t('entry.none') }}</span>
                <button v-if="!editing && patches.some(p=>getPatchInstanceId(p) === row.extras.patchRemovalFor)"
                  class="link" @click="exchange">＋ {{ t('entry.exchange') }}</button>
              </div>
              <p v-if="error?.field === 'target'" role="alert">{{ error.message }}</p>
            </section>

            <section v-if="row.route === 'sublingual'" :class="{modified: editing && original.extras.sublingualTier !== row.extras.sublingualTier}">
              <h4>{{ t('entry.hold') }} <span v-if="row.extras.sublingualTheta != null">θ {{ row.extras.sublingualTheta }}</span></h4>
              <div class="flex gap-1">
                <button v-for="(n,i) in durations" :key="n" class="choice grow"
                  :aria-pressed="row.extras.sublingualTier === i" @click="setTier(i)">{{ t('entry.minutes',{n}) }}</button>
              </div>
            </section>
            <template v-if="row.route === 'gel'">
              <section :class="{modified: editing && original.extras.gelSite !== row.extras.gelSite}">
                <h4>{{ t('entry.site') }}</h4>
                <div class="flex gap-1.5">
                  <button v-for="(key,i) in sites" :key="key" class="choice grow" :aria-pressed="row.extras.gelSite === i" @click="setSite(i)">{{ t(key) }}</button>
                </div>
              </section>
              <section data-field="area" :class="{modified: editing && original.extras.areaCm2 !== row.extras.areaCm2}">
                <h4><label for="area">{{ t('events.area') }}</label></h4>
                <input id="area" type="number" inputmode="decimal" v-model.number="row.extras.areaCm2" step="any"/>
                <p v-if="error?.field === 'area'" role="alert">{{ error.message }}</p>
              </section>
            </template>
          </div>
          <button v-if="!editing" class="choice w-full border-dashed text-pink-600" @click="add()">
            ＋ {{ t('entry.extra') }}
          </button>
          <section data-field="weight" :class="{modified: editing && weight !== initialWeight}">
            <button class="flex items-center w-full text-sm gap-2 min-h-11" :aria-expanded="showWeight" @click="showWeight = !showWeight">
              {{ t('entry.weight') }} <b>{{ weight }} kg</b>
              <span class="ml-auto text-pink-600 dark:text-pink-400">{{ t(showWeight ? 'nav.done' : 'entry.change') }}</span>
              <ChevronDown class="w-4 h-4" :class="{'rotate-180':showWeight}"/>
            </button>
            <input v-if="showWeight" type="number" inputmode="decimal" :aria-label="t('events.weightField')" step="any" v-model.number="weight"/>
            <p v-if="error?.field === 'weight'" role="alert">{{ error.message }}</p>
          </section>
          <button class="choice w-full flex justify-center items-center gap-2" :disabled="starred" @click="star">
            <Star class="w-4 h-4 text-amber-500" :class="{'fill-current':starred}"/>
            {{ t(starred ? 'entry.starred' : 'entry.star') }}
          </button>
        </div>
        <footer class="bar">
          <button class="px-2 text-sm" @click="close">{{ t('events.cancel') }}</button>
          <button class="primary" :disabled="busy" @click="submit"><Check class="w-4 h-4"/>
            {{ future ? t('entry.future') : editing ? t('entry.editSave') : rows.length > 1 ? t('entry.batch',{n:rows.length}) : t('events.save') }}
          </button>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style>
.dose-dialog {
  @apply bg-transparent text-slate-800 dark:text-slate-100 w-full max-w-lg p-0;
  --vh: 100dvh;
  position: fixed;
  top: var(--top,0px);
  bottom: auto;
  margin: 0 auto;
  max-height: var(--vh);
  transform: translateY(calc(var(--vh) / 2 - 50%));
}
.dose-dialog::backdrop { background: rgb(15 23 42 / 0.57); }
.dose-dialog .sheet {
  @apply bg-white dark:bg-slate-900 rounded-3xl flex flex-col overflow-hidden;
  max-height: calc(var(--vh) - 2rem);
}
.dose-dialog .bar { @apply flex shrink-0 items-center justify-between gap-3 px-4 sm:px-6 py-2.5 border-slate-200 dark:border-slate-800; }
.dose-dialog header { @apply border-b; }
.dose-dialog footer { @apply border-t; padding-bottom: max(.75rem,env(safe-area-inset-bottom)); }
.dose-dialog .body { @apply overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-4; }
.dose-dialog h4 { @apply text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5; }
.dose-dialog .hint { @apply text-xs text-slate-500 dark:text-slate-400 font-normal; }
.dose-dialog .badge { @apply text-xs text-pink-700 dark:text-pink-300 bg-pink-100 dark:bg-pink-950 rounded-lg px-2 py-1; }
.dose-dialog button { @apply transition-colors rounded-xl; touch-action: manipulation; }
.dose-dialog button:disabled { @apply opacity-60; }
.dose-dialog .choice, .dose-dialog .square, .dose-dialog input {
  @apply min-h-11 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl;
}
.dose-dialog .choice { @apply text-xs sm:text-sm font-semibold px-2 py-2; overflow-wrap:anywhere; }
.dose-dialog .square { @apply w-11 shrink-0 grid place-items-center; }
.dose-dialog .square svg { @apply w-[18px] h-[18px]; }
.dose-dialog .link { @apply text-xs font-semibold text-pink-700 dark:text-pink-300 px-2 min-h-10; }
.dose-dialog button:not(.primary):not(:disabled):hover { @apply bg-pink-50 dark:bg-pink-950; }
.dose-dialog button[aria-pressed=true] {
  @apply bg-pink-50 dark:bg-pink-950 text-pink-700 dark:text-pink-200 border-pink-500 ring-1 ring-inset ring-pink-500;
}
.dose-dialog input { @apply w-full min-w-0 px-2 py-1.5 text-base; }
.dose-dialog input[type=number] { appearance: textfield; }
.dose-dialog input::-webkit-inner-spin-button { appearance:none; }
.dark .dose-dialog input { color-scheme: dark; }
.dose-dialog .primary { @apply flex items-center justify-center gap-2 grow min-h-12 bg-pink-600 hover:bg-pink-700 text-sm font-bold text-white; }
.dose-dialog :focus-visible { @apply outline outline-2 outline-offset-1 outline-pink-500; }
.dose-dialog .modified { @apply border-l-2 border-pink-500 pl-2; }
.dose-dialog [role=alert] { @apply mt-1 text-sm text-red-600 dark:text-red-400; }
@media (max-width:639px) {
  .dose-dialog { transform: translateY(calc(var(--vh) - 100%)); }
  .dose-dialog .sheet { @apply rounded-b-none; max-height: calc(var(--vh) - .5rem); }
}
</style>
