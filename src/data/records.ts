import { computed, ref, shallowRef, watch } from 'vue';
import type { FullHRTJson } from '../types';
import { parsePackage } from './parsePackage';
import { SCHEMA_VERSION } from './repairPackage';

export const STORAGE_KEY = 'featheraqua_hrt_user_data_v2';

export function emptyPackage(): FullHRTJson {
  return { format: 'transmtf-hrt-tracker', schemaVersion: SCHEMA_VERSION, events: [], settings: {} };
}

export function useRecords(
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage
) {
  const personal = shallowRef(emptyPackage());
  const status = ref<'ready' | 'saved' | 'unsaved' | 'loadFailed'>('ready');
  const repairs = shallowRef<string[]>([]);
  const loadError = ref('');
  const syncNotice = ref<'synced' | 'conflict' | null>(null);
  const lastSavedAt = ref<number>(0);
  let unreadable: string | null = null;
  let lastSavedRaw: string | null = null;
  let suppressSave = false;

  try {
    unreadable = storage().getItem(STORAGE_KEY);
    if (unreadable !== null) {
      const changes: string[] = [];
      personal.value = parsePackage(unreadable, changes);
      repairs.value = changes;
      lastSavedRaw = unreadable;
      unreadable = null;
      status.value = 'saved';
      if (changes.includes('schemaVersion')) save();
    }
  } catch (err) {
    if (unreadable !== null && err instanceof Error) loadError.value = err.message;
    status.value = 'loadFailed';
  }

  function save() {
    if (suppressSave || status.value === 'loadFailed') return;
    try {
      const serialized = JSON.stringify(personal.value);
      storage().setItem(STORAGE_KEY, serialized);
      lastSavedRaw = serialized;
      lastSavedAt.value = Date.now();
      status.value = 'saved';
      repairs.value = [];
      syncNotice.value = null;
    } catch {
      status.value = 'unsaved';
    }
  }
  watch(personal, save, { flush: 'sync' });

  const current = computed({
    get: () => personal.value,
    set(value: FullHRTJson) {
      personal.value = value;
    },
  });

  // Only an explicitly confirmed import may replace unreadable storage.
  function importRecords(pkg: FullHRTJson) {
    if (status.value === 'loadFailed' && unreadable !== null) {
      status.value = 'ready';
      loadError.value = '';
    }
    current.value = { ...pkg };
  }

  /** Apply an update written by another browser tab without overwriting unsaved local edits. */
  function syncFromStorage(raw: string | null) {
    if (raw === lastSavedRaw) return;
    if (status.value === 'unsaved' || status.value === 'loadFailed') {
      syncNotice.value = 'conflict';
      return;
    }
    try {
      const next = raw === null ? emptyPackage() : parsePackage(raw, []);
      lastSavedRaw = raw;
      suppressSave = true;
      personal.value = next;
      suppressSave = false;
      status.value = raw === null ? 'ready' : 'saved';
      repairs.value = [];
      syncNotice.value = 'synced';
    } catch {
      suppressSave = false;
      syncNotice.value = 'conflict';
    }
  }

  return { current, status, save, unreadable, repairs, loadError, syncNotice, lastSavedAt, importRecords, syncFromStorage };
}
