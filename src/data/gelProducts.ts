import type { GelProduct } from '../types';

/** Built-in reference presets (only shown as quick-pick helper inside the gel dose calculator). */
export const BUILTIN_GEL_PRODUCTS: GelProduct[] = [
  { id: 'builtin_oestrogel', name: 'Oestrogel (0.06%)', mgPerUnit: 0.75, unitLabel: 'pump', defaultSite: 0, defaultAreaCm2: 750 },
  { id: 'builtin_divigel_1', name: 'Divigel 1.0 mg', mgPerUnit: 1.0, unitLabel: 'sachet', defaultSite: 1, defaultAreaCm2: 400 },
  { id: 'builtin_divigel_05', name: 'Divigel 0.5 mg', mgPerUnit: 0.5, unitLabel: 'sachet', defaultSite: 1, defaultAreaCm2: 400 },
  { id: 'builtin_estreva', name: 'Estreva (0.1%)', mgPerUnit: 0.5, unitLabel: 'pump', defaultSite: 0, defaultAreaCm2: 400 },
];
