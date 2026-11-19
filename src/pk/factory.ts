import { PkSimulator } from './pk_model';
import type { CalibrationMode, LabResult } from './calibration';
import type { DoseEvent } from '../types';

export interface CalibrationSettings {
  enabled: boolean;
  mode: CalibrationMode;
}

export const DEFAULT_CALIBRATION: CalibrationSettings = { enabled: true, mode: 'causal' };

/** 校正設定を反映した PkSimulator を作る */
export function createSimulator(
  events: DoseEvent[],
  labs: LabResult[] = [],
  calib: CalibrationSettings = DEFAULT_CALIBRATION
): PkSimulator {
  const sim = new PkSimulator(events);
  if (calib.enabled && labs.length > 0) sim.setCalibration(labs, calib.mode);
  return sim;
}
