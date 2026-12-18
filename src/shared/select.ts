import { currentPoint, emptyActuals, progressPercent, quarterIndexes, statusVsTarget } from "./math.ts";
import type { Goal, KpiRow, LinkedKpiStatus, Quarter, Scorecard, Series } from "./types.ts";

export interface ScorecardFilter {
  year: number;
  quarter: Quarter;
  category: string;
}

export interface GoalFilter {
  year: number;
  category: string;
  status: string;
}

export function seriesFor(kpiSeries: Record<string, Series> | undefined, year: number): Series {
  const existing = kpiSeries?.[String(year)];
  if (!existing) return { baseline: null, target: null, actuals: emptyActuals() };
  return existing;
}

export function selectRows(doc: Scorecard, filter: ScorecardFilter): KpiRow[] {
  const months = quarterIndexes(filter.quarter);
  return doc.kpis
    .filter((kpi) => filter.category === "All" || kpi.category === filter.category)
    .map((kpi) => {
      const series = seriesFor(kpi.series, filter.year);
      const point = currentPoint(series.actuals, months);
      return {
        kpi,
        year: filter.year,
        series,
        current: point.value,
        monthIndex: point.monthIndex,
        status: statusVsTarget(point.value, series.target, kpi.direction),
        progress: progressPercent(point.value, series.baseline, series.target, kpi.direction),
      };
    });
}

export function selectGoals(doc: Scorecard, filter: GoalFilter): Goal[] {
  return doc.goals.filter((goal) => {
    if (goal.year !== filter.year) return false;
    if (filter.category !== "All" && goal.category !== filter.category) return false;
    if (filter.status !== "All" && goal.status !== filter.status) return false;
    return true;
  });
}

export function defaultYear(doc: Scorecard): number {
  if (doc.meta.years.includes(2026)) return 2026;
  const sorted = [...doc.meta.years].sort((a, b) => a - b);
  return sorted[sorted.length - 1] ?? 2026;
}

/** Linked KPI status uses the goal year and the full year, not the scorecard quarter. */
export function linkedKpiStatuses(doc: Scorecard, goal: Goal): LinkedKpiStatus[] {
  return goal.kpiIds.map((id) => {
    const kpi = doc.kpis.find((item) => item.id === id);
    if (!kpi) {
      return { id, name: "Removed KPI", status: "no_data", current: null, missing: true };
    }
    const series = seriesFor(kpi.series, goal.year);
    const point = currentPoint(series.actuals, quarterIndexes("all"));
    return {
      id,
      name: kpi.name,
      status: statusVsTarget(point.value, series.target, kpi.direction),
      current: point.value,
      missing: false,
    };
  });
}

export function goalProgressAverage(goals: readonly { progress: number }[]): number | null {
  if (goals.length === 0) return null;
  const total = goals.reduce((sum, goal) => sum + goal.progress, 0);
  return total / goals.length;
}
