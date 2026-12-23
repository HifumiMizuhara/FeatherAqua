import { ref } from 'vue';

const STORAGE_KEY = 'featheraqua_notifications_enabled';

function loadPref(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

const notificationsEnabled = ref<boolean>(typeof localStorage !== 'undefined' ? loadPref() : false);
const notifiedIds = new Set<string>();

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function toggleNotifications(enable: boolean): Promise<boolean> {
  if (!enable) {
    notificationsEnabled.value = false;
    try { localStorage.setItem(STORAGE_KEY, 'false'); } catch { /* ignore */ }
    return false;
  }
  if (!isNotificationSupported()) return false;
  let perm = Notification.permission;
  if (perm === 'default') {
    perm = await Notification.requestPermission();
  }
  const ok = perm === 'granted';
  notificationsEnabled.value = ok;
  try { localStorage.setItem(STORAGE_KEY, String(ok)); } catch { /* ignore */ }
  return ok;
}

export function fireLocalNotification(key: string, title: string, body: string) {
  if (!notificationsEnabled.value || !isNotificationSupported()) return;
  if (Notification.permission !== 'granted') return;
  if (notifiedIds.has(key)) return;
  notifiedIds.add(key);
  try {
    new Notification(title, { body, tag: key });
  } catch {
    /* ignore in restricted contexts */
  }
}

export function useNotifications() {
  return {
    notificationsEnabled,
    isNotificationSupported,
    toggleNotifications,
    fireLocalNotification,
  };
}
