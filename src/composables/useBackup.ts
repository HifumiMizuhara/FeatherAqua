import { ref, computed } from 'vue';

const STORAGE_KEY = 'featheraqua_last_backup_at';
const DISMISS_KEY = 'featheraqua_backup_remind_dismissed_at';
export const BACKUP_REMIND_DAYS = 14;

function readTimestamp(key: string): number {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

const lastBackupAt = ref<number>(typeof localStorage !== 'undefined' ? readTimestamp(STORAGE_KEY) : 0);
const dismissedAt = ref<number>(typeof localStorage !== 'undefined' ? readTimestamp(DISMISS_KEY) : 0);

export function markBackupDone() {
  const now = Date.now();
  lastBackupAt.value = now;
  try {
    localStorage.setItem(STORAGE_KEY, String(now));
  } catch {
    /* ignore */
  }
}

export function dismissBackupReminder() {
  const now = Date.now();
  dismissedAt.value = now;
  try {
    localStorage.setItem(DISMISS_KEY, String(now));
  } catch {
    /* ignore */
  }
}

export function useBackup() {
  const daysSinceBackup = computed<number | null>(() => {
    if (!lastBackupAt.value) return null;
    return Math.floor((Date.now() - lastBackupAt.value) / 86400000);
  });

  function shouldRemind(recordCount: number): boolean {
    if (recordCount < 5) return false;
    const now = Date.now();
    if (dismissedAt.value && now - dismissedAt.value < 2 * 86400000) return false;
    if (!lastBackupAt.value) return true;
    return now - lastBackupAt.value >= BACKUP_REMIND_DAYS * 86400000;
  }

  return { lastBackupAt, daysSinceBackup, shouldRemind, markBackupDone, dismissBackupReminder };
}
