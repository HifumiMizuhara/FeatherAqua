<script setup lang="ts">
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { useConfirmState } from '../composables/useConfirm';
import { useLightDismissFallback } from '../utils/dialogLightDismiss';
import { t } from '../i18n';

const { activeRequest, openCount, settleConfirm } = useConfirmState();
const dialog = ref<HTMLDialogElement>();
const cancelBtn = ref<HTMLButtonElement>();

let teardownLightDismiss: (() => void) | null = null;

watch(openCount, async () => {
  if (!activeRequest.value) return;
  await nextTick();
  const el = dialog.value;
  if (!el) return;
  if (!el.open) el.showModal();
  if (!teardownLightDismiss) {
    teardownLightDismiss = useLightDismissFallback(el);
  }
  cancelBtn.value?.focus({ preventScroll: true });
});

onUnmounted(() => teardownLightDismiss?.());

function onClose() {
  const el = dialog.value;
  const accepted = el?.returnValue === 'confirm';
  if (el) el.returnValue = '';
  settleConfirm(accepted);
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="confirm-dialog"
      closedby="any"
      aria-labelledby="confirm-dialog-title"
      @close="onClose"
    >
      <div v-if="activeRequest" class="p-5 sm:p-6 space-y-4">
        <h1
          id="confirm-dialog-title"
          class="text-base font-bold text-slate-900 dark:text-slate-100"
        >
          {{ activeRequest.title ?? t('nav.confirmTitle') }}
        </h1>
        <p class="text-sm leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
          {{ activeRequest.message }}
        </p>
        <button
          v-if="activeRequest.extra"
          type="button"
          class="w-full min-h-11 px-4 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
          @click="activeRequest.extra.run()"
        >
          {{ activeRequest.extra.label }}
        </button>
        <form method="dialog" class="flex items-center justify-end gap-2 pt-2">
          <button
            ref="cancelBtn"
            type="submit"
            value="cancel"
            autofocus
            class="min-h-11 px-4 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
          >
            {{ activeRequest.cancelLabel ?? t('events.cancel') }}
          </button>
          <button
            type="submit"
            value="confirm"
            class="min-h-11 px-4 rounded-xl text-sm font-bold text-white shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            :class="activeRequest.destructive !== false
              ? 'bg-red-600 hover:bg-red-700 focus-visible:outline-red-500'
              : 'bg-pink-600 hover:bg-pink-700 focus-visible:outline-pink-500'"
          >
            {{ activeRequest.confirmLabel ?? t('nav.confirmOk') }}
          </button>
        </form>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.confirm-dialog {
  @apply bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-0 w-[min(calc(100vw-2rem),26rem)];
}
</style>
