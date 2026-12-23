import { PkSimulator } from './pk_model';
import { isCalibrationModel, type CalibrationMode, type CalibrationModel, type LabResult } from './calibration';
import type { DoseEvent } from '../types';

export interface CalibrationSettings {
  enabled: boolean;
  model: CalibrationModel;
  mode: CalibrationMode;
}

/** 本家 (Transmtf-HRT-Tracker) と同じ既定: EKF */
export const DEFAULT_CALIBRATION: CalibrationSettings = { enabled: true, model: 'ekf', mode: 'causal' };

/**
 * パッケージの settings から校正設定を読む。
 * - このアプリ形式: settings.calibration = { enabled, model, mode }
 * - 本家形式:       settings.calibrationModel / settings.calibrationMode
 * model 指定のない旧形式の settings.calibration は、当時唯一の実装だった OU-Kalman とみなす。
 */
export function readCalibrationSettings(settings: Record<string, any> | undefined): CalibrationSettings {
  const c = settings?.calibration;
  const upstreamModel = settings?.calibrationModel;
  const upstreamMode = settings?.calibrationMode;
  const model: CalibrationModel = isCalibrationModel(c?.model)
    ? c.model
    : isCalibrationModel(upstreamModel)
      ? upstreamModel
      : c
        ? 'ou-kalman'
        : DEFAULT_CALIBRATION.model;
  const rawMode = c?.mode ?? upstreamMode;
  return {
    enabled: typeof c?.enabled === 'boolean' ? c.enabled : DEFAULT_CALIBRATION.enabled,
    model,
    mode: rawMode === 'retrospective' ? 'retrospective' : rawMode === 'causal' ? 'causal' : DEFAULT_CALIBRATION.mode,
  };
}

/** settings に校正設定を書き込む (本家形式のキーも同期して互換を保つ) */
export function writeCalibrationSettings(
  settings: Record<string, any> | undefined,
  c: CalibrationSettings
): Record<string, any> {
  return {
    ...(settings ?? {}),
    calibration: { ...c },
    calibrationModel: c.model,
    calibrationMode: c.mode,
  };
}

/** 校正設定を反映した PkSimulator を作る */
export function createSimulator(
  events: DoseEvent[],
  labs: LabResult[] = [],
  calib: CalibrationSettings = DEFAULT_CALIBRATION
): PkSimulator {
  const sim = new PkSimulator(events);
  const activeLabs = labs.filter((l) => !l.excluded);
  if (calib.enabled && activeLabs.length > 0) sim.setCalibration(activeLabs, calib.mode, calib.model);
  return sim;
}
