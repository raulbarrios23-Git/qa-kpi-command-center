import type { GoalStatus, KpiStatus, Quarter } from "./types.ts";

export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** A result within 15% of target (on the bad side) is at risk. On target is on track. */
export const AT_RISK_RATIO = 0.15;

/** When the target is 0, the 15% band collapses, so the band is this absolute width. */
export const ZERO_TARGET_BAND = 0.15;

export const KPI_STATUS_LABEL: Record<KpiStatus, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
  no_data: "No data",
};

export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  not_started: "Not started",
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
  done: "Done",
};

export const QUARTER_LABEL: Record<Quarter, string> = {
  all: "Full year",
  Q1: "Q1",
  Q2: "Q2",
  Q3: "Q3",
  Q4: "Q4",
};

export const KPI_STATUS_RANK: Record<KpiStatus, number> = {
  off_track: 0,
  at_risk: 1,
  on_track: 2,
  no_data: 3,
};

export const GOAL_STATUS_RANK: Record<GoalStatus, number> = {
  off_track: 0,
  at_risk: 1,
  on_track: 2,
  not_started: 3,
  done: 4,
};
