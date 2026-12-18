export const KPI_CATEGORIES = ["Quality", "Velocity", "Automation", "Process"] as const;
export const GOAL_CATEGORIES = [
  "Quality",
  "Automation",
  "Process",
  "People/Team",
  "Compliance",
] as const;
export const QUARTERS = ["all", "Q1", "Q2", "Q3", "Q4"] as const;
export const KPI_STATUSES = ["on_track", "at_risk", "off_track", "no_data"] as const;
export const GOAL_STATUSES = [
  "not_started",
  "on_track",
  "at_risk",
  "off_track",
  "done",
] as const;
export const DIRECTIONS = ["higher", "lower"] as const;

export type KpiCategory = (typeof KPI_CATEGORIES)[number];
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];
export type Quarter = (typeof QUARTERS)[number];
export type KpiStatus = (typeof KPI_STATUSES)[number];
export type GoalStatus = (typeof GOAL_STATUSES)[number];
export type Direction = (typeof DIRECTIONS)[number];

export interface Series {
  baseline: number | null;
  target: number | null;
  actuals: (number | null)[];
}

export interface Kpi {
  id: string;
  name: string;
  category: KpiCategory;
  owner: string;
  unit: string;
  direction: Direction;
  decimals: number;
  description: string;
  notes: string;
  series: Record<string, Series>;
}

export interface KeyResult {
  id: string;
  title: string;
  progress: number;
}

export interface Goal {
  id: string;
  year: number;
  title: string;
  description: string;
  category: GoalCategory;
  owner: string;
  start: string;
  due: string;
  status: GoalStatus;
  progress: number;
  kpiIds: string[];
  keyResults: KeyResult[];
}

export interface Meta {
  schemaVersion: 1;
  title: string;
  owner: string;
  role: string;
  lede: string;
  asOf: string;
  companionUrl: string;
  companionLabel: string;
  years: number[];
}

export interface Scorecard {
  schemaVersion: 1;
  meta: Meta;
  kpis: Kpi[];
  goals: Goal[];
}

export interface AccessRecord {
  ownerSub: string | null;
  ownerUserId: number | null;
  ownerLabel: string | null;
}

export interface KpiRow {
  kpi: Kpi;
  year: number;
  series: Series;
  current: number | null;
  monthIndex: number | null;
  status: KpiStatus;
  progress: number | null;
}

export interface LinkedKpiStatus {
  id: string;
  name: string;
  status: KpiStatus;
  current: number | null;
  missing: boolean;
}
