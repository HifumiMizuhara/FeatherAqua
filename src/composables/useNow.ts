import { ref, onMounted, onUnmounted } from 'vue';

const nowMs = ref<number>(Date.now());
let subscribers = 0;
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  nowMs.value = Date.now();
}

export function useNow() {
  onMounted(() => {
    if (subscribers === 0) {
      tick();
      timer = setInterval(tick, 30000);
    }
    subscribers++;
  });
  onUnmounted(() => {
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  });
  return nowMs;
}
