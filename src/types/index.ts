export interface DoseEventExtras {
  patchInstanceId?: string;
  patchRemovalFor?: string;
  releaseRateUGPerDay?: number;
  plannedWearHours?: number;
  sublingualTheta?: number;
  sublingualTier?: number;
  areaCm2?: number;
  gelSite?: number | string; // 0: arm/trunk, 1: thigh, 2: scrotal
  site?: string;
  note?: string;
  routineId?: string; // set when logged from a routine, with the occurrence it covers
  routineSlotH?: number;
  [key: string]: any;
}

export interface DoseEvent {
  id: string;
  route: string;
  ester: string;
  timeH: number;
  doseMG: number;
  weightKG: number;
  extras?: DoseEventExtras;
}

export interface GelProduct {
  id: string;
  name: string;
  mgPerUnit: number;
  unitLabel: string; // e.g. 'pump' | 'sachet' | custom
  defaultSite?: number;
  defaultAreaCm2?: number;
}

export interface RoutineEntryTemplate {
  route: string;
  ester: string;
  doseMG: number;
  extras: DoseEventExtras;
}

export interface Routine {
  id: string;
  label: string;
  entries: RoutineEntryTemplate[];
  intervalHours: number;
  startTimeH: number;
  enabled: boolean;
  skippedThroughH?: number; // occurrences up to this time need no record
}

export interface SymptomLog {
  id: string;
  timeH: number;
  mood: number; // 1-5
  tags: string[];
  note?: string;
}

export interface RouteBreakdown {
  total_pg_ml: number;
  injection_pg_ml: number;
  patch_pg_ml: number;
  gel_pg_ml: number;
  oral_pg_ml: number;
  sublingual_pg_ml: number;
  baseline_pg_ml: number;
  cpa_ng_ml: number;
}

export interface SimPoint {
  timeH: number;
  timestampMs: number;
  dateStr: string;
  e2Total: number;
  cpa: number;
  e2Injection: number;
  e2Patch: number;
  e2Gel: number;
  e2Oral: number;
  e2Sublingual: number;
  e2Dcdt: number;
  e2Baseline: number;
  e2Ci95Low: number;
  e2Ci95High: number;
  e2Ci68Low: number;
  e2Ci68High: number;
}

export interface FullHRTJson {
  format?: string;
  schemaVersion?: number;
  events: DoseEvent[];
  labResults?: any[];
  gelProducts?: GelProduct[];
  symptomLogs?: SymptomLog[];
  settings?: Record<string, any>;
  [key: string]: any;
}

export type TimeWindowOption = '1d' | '7d' | '15d' | '30d' | 'all' | 'custom';

export type { LabResult, LabBiomarkers, LabAssay, CalibrationMode, CalibrationModel } from '../pk/calibration';
