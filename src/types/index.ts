export interface DoseEventExtras {
  patchInstanceId?: string;
  patchRemovalFor?: string;
  releaseRateUGPerDay?: number;
  sublingualTheta?: number;
  sublingualTier?: number;
  areaCm2?: number;
  gelSite?: number | string; // 0: arm/trunk, 1: thigh, 2: scrotal
  site?: string;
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

export interface RouteBreakdown {
  total_pg_ml: number;
  injection_pg_ml: number;
  patch_pg_ml: number;
  gel_pg_ml: number;
  oral_pg_ml: number;
  sublingual_pg_ml: number;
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
}

export interface FullHRTJson {
  format?: string;
  schemaVersion?: number;
  events: DoseEvent[];
  labResults?: any[];
  gelProducts?: any[];
  settings?: Record<string, any>;
  [key: string]: any;
}

export type TimeWindowOption = '1d' | '7d' | '15d' | '30d' | 'all' | 'custom';

export type { LabResult, CalibrationMode } from '../pk/calibration';
