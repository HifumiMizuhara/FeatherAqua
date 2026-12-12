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
  let unreadable: string | null = null;
  try {
    unreadable = storage().getItem(STORAGE_KEY);
    if (unreadable !== null) {
      personal.value = parsePackage(unreadable);
      unreadable = null;
      status.value = 'saved';
    }
  } catch {
    status.value = 'loadFailed';
  }

  function save() {
    if (status.value === 'loadFailed') return;
    try {
      storage().setItem(STORAGE_KEY, JSON.stringify(personal.value));
      status.value = 'saved';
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
  return { current, demo, status, save, unreadable };
}
