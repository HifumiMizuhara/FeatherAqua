import { computed, ref, shallowRef, watch } from 'vue';
import type { FullHRTJson } from '../types';
import { parsePackage } from './parsePackage';

const STORAGE_KEY = 'featheraqua_hrt_user_data_v2';
export function emptyPackage(): FullHRTJson {
  return { format: 'transmtf-hrt-tracker', schemaVersion: 1, events: [], settings: {} };
}

export function useRecords(storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
  const personal = shallowRef(emptyPackage());
  const demo = shallowRef<FullHRTJson | null>(null);
  const status = ref<'ready' | 'saved' | 'unsaved' | 'loadFailed'>('ready');
  const repairs = shallowRef<string[]>([]);
  const loadError = ref('');
  let unreadable: string | null = null;
  try {
    unreadable = storage().getItem(STORAGE_KEY);
    if (unreadable !== null) {
      const changes: string[] = [];
      personal.value = parsePackage(unreadable, changes);
      repairs.value = changes;
      unreadable = null;
      status.value = 'saved';
    }
  } catch (err) {
    if (unreadable !== null && err instanceof Error) loadError.value = err.message;
    status.value = 'loadFailed';
  }

  function save() {
    if (status.value === 'loadFailed') return;
    try {
      storage().setItem(STORAGE_KEY, JSON.stringify(personal.value));
      status.value = 'saved';
      repairs.value = [];
    } catch {
      status.value = 'unsaved';
    }
  }
  watch(personal, save, { flush: 'sync' });

  const current = computed({
    get: () => demo.value ?? personal.value,
    set(value: FullHRTJson) {
      if (demo.value) demo.value = value;
      else personal.value = value;
    },
  });
  // Only an explicitly confirmed import may replace unreadable storage.
  function importRecords(pkg: FullHRTJson) {
    if (!demo.value && status.value === 'loadFailed' && unreadable !== null) {
      status.value = 'ready';
      loadError.value = '';
    }
    current.value = { ...pkg };
  }
  return { current, demo, status, save, unreadable, repairs, loadError, importRecords };
}
