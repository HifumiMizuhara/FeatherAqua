import { ref, shallowRef } from 'vue';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Optional side action that leaves the dialog open, e.g. downloading a backup first. */
  extra?: { label: string; run: () => void };
}

const activeRequest = shallowRef<ConfirmOptions | null>(null);
const openCount = ref(0);
let resolver: ((ok: boolean) => void) | null = null;

export function askConfirm(options: ConfirmOptions | string): Promise<boolean> {
  // Resolve any superseded pending confirmation safely as cancelled.
  if (resolver) {
    resolver(false);
    resolver = null;
  }
  const opts = typeof options === 'string' ? { message: options } : options;
  activeRequest.value = opts;
  openCount.value++;
  return new Promise<boolean>((resolve) => {
    resolver = resolve;
  });
}

export function settleConfirm(result: boolean) {
  const fn = resolver;
  resolver = null;
  activeRequest.value = null;
  if (fn) fn(result);
}

export function useConfirmState() {
  return { activeRequest, openCount, settleConfirm };
}
