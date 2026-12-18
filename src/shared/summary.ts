import { MONTH_NAMES } from "./constants.ts";
import { directionPhrase, formatMeasure } from "./format.ts";
import { badRatio } from "./math.ts";
import { goalProgressAverage } from "./select.ts";
import type { GoalStatus, KpiRow, KpiStatus, Quarter } from "./types.ts";

function joinAnd(parts: string[]): string {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

export function periodPhrase(year: number, quarter: Quarter, category: string): string {
  const period = quarter === "all" ? "for the full year" : `in ${quarter}`;
  const cat = category === "All" ? "across all categories" : `in ${category}`;
  return `In ${year}, ${period}, ${cat}`;
}

function kpiStatusClause(on: number, risk: number, off: number): string {
  const total = on + risk + off;
  const buckets = [
    on ? { count: on, label: "on track" } : null,
    risk ? { count: risk, label: "at risk" } : null,
    off ? { count: off, label: "off track" } : null,
  ].filter((bucket): bucket is { count: number; label: string } => bucket !== null);
  if (buckets.length === 1) {
    const only = buckets[0];
    if (!only) return "none are reported";
    return `all ${total} ${total === 1 ? "KPI is" : "KPIs are"} ${only.label}`;
  }
  const pieces = buckets.map((bucket, index) => {
    if (index === 0) {
      return `${bucket.count} of ${total} ${total === 1 ? "KPI is" : "KPIs are"} ${bucket.label}`;
    }
    return `${bucket.count} ${bucket.count === 1 ? "is" : "are"} ${bucket.label}`;
  });
  return joinAnd(pieces);
}

function highlight(rows: KpiRow[]): string {
  const reported = rows.filter((row) => row.status !== "no_data" && row.current !== null && row.series.target !== null);
  if (reported.length === 0) return "";
  const ranked = [...reported].sort((a, b) => {
    const rank: Record<KpiStatus, number> = { off_track: 0, at_risk: 1, on_track: 2, no_data: 3 };
    const byStatus = rank[a.status] - rank[b.status];
    if (byStatus !== 0) return byStatus;
    return (badRatio(b.current, b.series.target, b.kpi.direction) ?? 0) -
      (badRatio(a.current, a.series.target, a.kpi.direction) ?? 0);
  });
  const row = ranked[0];
  if (!row || row.current === null) return "";
  return `${row.kpi.name} is ${formatMeasure(row.current, row.kpi.unit, row.kpi.decimals)} against a target of ${formatMeasure(row.series.target, row.kpi.unit, row.kpi.decimals)} ${directionPhrase(row.kpi.direction)}.`;
}

export function scorecardSummary(
  year: number,
  quarter: Quarter,
  category: string,
  rows: KpiRow[],
): string {
  const scope = periodPhrase(year, quarter, category);
  if (rows.length === 0) {
    return `${scope}, no KPIs match this filter.`;
  }
  const on = rows.filter((row) => row.status === "on_track").length;
  const risk = rows.filter((row) => row.status === "at_risk").length;
  const off = rows.filter((row) => row.status === "off_track").length;
  const reported = on + risk + off;
  const missing = rows.length - reported;
  if (reported === 0) {
    const noun = rows.length === 1 ? "KPI" : "KPIs";
    return `${scope}, no monthly actuals have been reported yet. Annual targets are set for ${rows.length} ${noun}.`;
  }
  const missingText =
    missing > 0 ? ` ${missing} ${missing === 1 ? "KPI has" : "KPIs have"} no actuals in this period.` : "";
  const callout = highlight(rows);
  return `${scope}, ${kpiStatusClause(on, risk, off)}.${callout ? ` ${callout}` : ""}${missingText}`;
}

function goalClause(counts: { count: number; label: string }[]): string {
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  if (counts.length === 1) {
    const only = counts[0];
    if (!only) return "no goals are in this set";
    return `All ${total} ${total === 1 ? "goal is" : "goals are"} ${only.label}.`;
  }
  const pieces = counts.map((item, index) => {
    const verb = item.count === 1 ? "is" : "are";
    if (index === 0) return `${item.count} ${item.count === 1 ? "goal is" : "goals are"} ${item.label}`;
    return `${item.count} ${verb} ${item.label}`;
  });
  return `${joinAnd(pieces)}.`;
}

export function goalsSummary(
  year: number,
  category: string,
  goals: readonly { status: GoalStatus; progress: number }[],
): string {
  const cat = category === "All" ? "across all goal categories" : `in ${category}`;
  if (goals.length === 0) {
    return `In ${year}, ${cat}, no department goals match this filter.`;
  }
  const average = goalProgressAverage(goals);
  const rounded = average === null ? 0 : Math.round(average);
  const order: GoalStatus[] = ["done", "on_track", "at_risk", "off_track", "not_started"];
  const labels: Record<GoalStatus, string> = {
    done: "done",
    on_track: "on track",
    at_risk: "at risk",
    off_track: "off track",
    not_started: "not started",
  };
  const counts = order
    .map((status) => ({ count: goals.filter((goal) => goal.status === status).length, label: labels[status] }))
    .filter((item) => item.count > 0);
  return `In ${year}, ${cat}, department progress averages ${rounded}%. ${goalClause(counts)}`;
}

export function pointSentence(row: KpiRow): string {
  if (row.current === null || row.monthIndex === null) {
    return "No monthly actual in the selected period.";
  }
  const month = MONTH_NAMES[row.monthIndex] ?? "This month";
  const value = formatMeasure(row.current, row.kpi.unit, row.kpi.decimals);
  if (row.series.target === null || row.status === "no_data") {
    return `${month} is ${value}. No annual target is set.`;
  }
  const target = formatMeasure(row.series.target, row.kpi.unit, row.kpi.decimals);
  const judgment =
    row.status === "on_track" ? "on track" : row.status === "at_risk" ? "at risk" : "off track";
  return `${month} is ${value}, ${judgment} against a target of ${target} ${directionPhrase(row.kpi.direction)}.`;
}
