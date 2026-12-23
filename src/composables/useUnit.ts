import { ref, computed } from 'vue';

export type E2Unit = 'pg/ml' | 'pmol/l';

export const PMOL_PER_PG = 3.671;
const STORAGE_KEY = 'featheraqua_e2_display_unit';

function loadUnit(): E2Unit {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'pmol/l' || v === 'pg/ml') return v;
  } catch {
    /* session only */
  }
  return 'pg/ml';
}

const e2Unit = ref<E2Unit>(loadUnit());

export function setE2Unit(u: E2Unit) {
  e2Unit.value = u;
  try {
    localStorage.setItem(STORAGE_KEY, u);
  } catch {
    /* session only */
  }
}

export function fromPgMl(pgMl: number, unit: E2Unit = e2Unit.value): number {
  return unit === 'pmol/l' ? pgMl * PMOL_PER_PG : pgMl;
}

export function toPgMl(val: number, unit: E2Unit = e2Unit.value): number {
  return unit === 'pmol/l' ? val / PMOL_PER_PG : val;
}

export function e2UnitLabel(unit: E2Unit = e2Unit.value): string {
  return unit === 'pmol/l' ? 'pmol/L' : 'pg/mL';
}

export function formatE2(pgMl: number, decimals?: number): string {
  const unit = e2Unit.value;
  const v = fromPgMl(pgMl, unit);
  const d = decimals ?? (unit === 'pmol/l' ? 0 : 1);
  return v.toFixed(d);
}

export function useE2Unit() {
  const unitLabel = computed(() => e2UnitLabel(e2Unit.value));
  const scaleFactor = computed(() => (e2Unit.value === 'pmol/l' ? PMOL_PER_PG : 1));
  return {
    e2Unit,
    unitLabel,
    scaleFactor,
    setE2Unit,
    fromPgMl,
    toPgMl,
    formatE2,
  };
}
