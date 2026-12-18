import { AT_RISK_RATIO, ZERO_TARGET_BAND } from "./constants.ts";
import type { Direction, KpiStatus, Quarter } from "./types.ts";

export function finiteOrNull(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export function quarterIndexes(quarter: Quarter): number[] {
  if (quarter === "Q1") return [0, 1, 2];
  if (quarter === "Q2") return [3, 4, 5];
  if (quarter === "Q3") return [6, 7, 8];
  if (quarter === "Q4") return [9, 10, 11];
  return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
}

export function valueAt(actuals: readonly (number | null)[] | undefined, index: number): number | null {
  if (!actuals || index < 0 || index >= actuals.length) return null;
  return finiteOrNull(actuals[index]);
}

/** Latest finite actual in the selected months. Zero counts. Blank months do not. */
export function currentPoint(
  actuals: readonly (number | null)[] | undefined,
  monthIndexes: readonly number[],
): { value: number | null; monthIndex: number | null } {
  for (let i = monthIndexes.length - 1; i >= 0; i -= 1) {
    const monthIndex = monthIndexes[i];
    if (monthIndex === undefined) continue;
    const value = valueAt(actuals, monthIndex);
    if (value !== null) return { value, monthIndex };
  }
  return { value: null, monthIndex: null };
}

/**
 * Status of a current value against an annual target.
 * Higher is better: on track at or above target; at risk within 15% below it.
 * Lower is better: on track at or below target; at risk within 15% above it.
 * A target of 0 has no relative width, so the at-risk band is ±0.15 in the KPI's unit.
 * A missing current or target is "no data", including an all-blank month list.
 */
export function statusVsTarget(
  current: number | null,
  target: number | null,
  direction: Direction,
): KpiStatus {
  if (current === null || target === null) return "no_data";
  if (target === 0) {
    const badGap = direction === "higher" ? target - current : current - target;
    if (badGap <= 0) return "on_track";
    if (badGap <= ZERO_TARGET_BAND) return "at_risk";
    return "off_track";
  }
  const badRatio =
    direction === "higher" ? (target - current) / Math.abs(target) : (current - target) / Math.abs(target);
  if (badRatio <= 0) return "on_track";
  if (badRatio <= AT_RISK_RATIO + 1e-9) return "at_risk";
  return "off_track";
}

/**
 * Progress from baseline toward the annual target, clamped to 0–100.
 * Null when current, baseline, or target is missing — an empty period is not 0%.
 * Already past the target is 100. Worse than the baseline is 0.
 * When baseline and target are equal, meeting the target is 100 and missing it is 0.
 */
export function progressPercent(
  current: number | null,
  baseline: number | null,
  target: number | null,
  direction: Direction,
): number | null {
  if (current === null || baseline === null || target === null) return null;
  const gap = direction === "higher" ? target - baseline : baseline - target;
  const moved = direction === "higher" ? current - baseline : baseline - current;
  if (gap === 0) {
    const meets = direction === "higher" ? current >= target : current <= target;
    return meets ? 100 : 0;
  }
  const raw = (moved / gap) * 100;
  if (!Number.isFinite(raw)) return null;
  return Math.min(100, Math.max(0, raw));
}

/** How far the bad side of target the value sits. Used only to pick a highlight. */
export function badRatio(current: number | null, target: number | null, direction: Direction): number | null {
  if (current === null || target === null) return null;
  if (target === 0) {
    const badGap = direction === "higher" ? target - current : current - target;
    return badGap / ZERO_TARGET_BAND;
  }
  return direction === "higher" ? (target - current) / Math.abs(target) : (current - target) / Math.abs(target);
}

export function emptyActuals(): (number | null)[] {
  return Array.from({ length: 12 }, () => null);
}

export function isOverdue(status: string, due: string, today: string): boolean {
  return status !== "done" && due < today;
}

export function todayIso(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
