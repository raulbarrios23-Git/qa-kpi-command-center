import type { Goal, Kpi, Scorecard, Series } from "../shared/types.ts";
import { emptySeries, parseGoalDraft, parseGoalReplace, parseKpiDraft, parseKpiPatch, parseMetaPatch, parseScorecard, parseSeriesBody, uniqueId } from "../shared/validate.ts";

export class MutationError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "MutationError";
    this.status = status;
  }
}

function fail(status: number, message: string): never {
  throw new MutationError(status, message);
}

export function replaceScorecard(_current: Scorecard, input: unknown): Scorecard {
  const parsed = parseScorecard(input);
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  return parsed.value;
}

export function addKpi(current: Scorecard, input: unknown): { scorecard: Scorecard; id: string } {
  const body = asBody(input);
  const id = uniqueId(typeof body.id === "string" && body.id.trim() ? body.id : String(body.name ?? "kpi"), current.kpis.map((kpi) => kpi.id));
  const parsed = parseKpiDraft({ ...body, id }, current.meta.years, current.kpis.map((kpi) => kpi.id));
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  return { scorecard: { ...current, kpis: [...current.kpis, parsed.value] }, id: parsed.value.id };
}

export function updateKpi(current: Scorecard, id: string, input: unknown): Scorecard {
  const index = current.kpis.findIndex((kpi) => kpi.id === id);
  if (index < 0) fail(404, `No KPI with id ${id}.`);
  const parsed = parseKpiPatch(input);
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  const next = current.kpis.slice();
  const existing = next[index];
  if (!existing) fail(404, `No KPI with id ${id}.`);
  next[index] = { ...existing, ...parsed.value, id, series: existing.series };
  return { ...current, kpis: next };
}

export function deleteKpi(current: Scorecard, id: string): Scorecard {
  if (!current.kpis.some((kpi) => kpi.id === id)) fail(404, `No KPI with id ${id}.`);
  return {
    ...current,
    kpis: current.kpis.filter((kpi) => kpi.id !== id),
    goals: current.goals.map((goal) => ({ ...goal, kpiIds: goal.kpiIds.filter((kpiId) => kpiId !== id) })),
  };
}

export function setSeries(current: Scorecard, id: string, year: number, input: unknown): Scorecard {
  if (!current.meta.years.includes(year)) fail(404, `${year} is not a reporting year.`);
  const index = current.kpis.findIndex((kpi) => kpi.id === id);
  if (index < 0) fail(404, `No KPI with id ${id}.`);
  const parsed = parseSeriesBody(input);
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  const next = current.kpis.slice();
  const existing = next[index];
  if (!existing) fail(404, `No KPI with id ${id}.`);
  next[index] = {
    ...existing,
    series: { ...existing.series, [String(year)]: parsed.value },
  };
  return { ...current, kpis: next };
}

export function addYear(current: Scorecard, year: number): Scorecard {
  if (current.meta.years.includes(year)) fail(409, `${year} is already a reporting year.`);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) fail(400, "Year must be from 2000 to 2100.");
  const years = [...current.meta.years, year].sort((a, b) => a - b);
  const kpis = current.kpis.map((kpi) => ({
    ...kpi,
    series: { ...kpi.series, [String(year)]: emptySeries() },
  }));
  return { ...current, meta: { ...current.meta, years }, kpis };
}

export function deleteYear(current: Scorecard, year: number): Scorecard {
  if (!current.meta.years.includes(year)) fail(404, `${year} is not a reporting year.`);
  if (current.meta.years.length <= 1) fail(400, "Keep at least one reporting year.");
  const years = current.meta.years.filter((item) => item !== year);
  const kpis = current.kpis.map((kpi) => {
    const series = { ...kpi.series };
    delete series[String(year)];
    return { ...kpi, series };
  });
  return {
    ...current,
    meta: { ...current.meta, years },
    kpis,
    goals: current.goals.filter((goal) => goal.year !== year),
  };
}

export function addGoal(current: Scorecard, input: unknown): { scorecard: Scorecard; id: string } {
  const body = asBody(input);
  const id = uniqueId(
    typeof body.id === "string" && body.id.trim() ? body.id : String(body.title ?? "goal"),
    current.goals.map((goal) => goal.id),
  );
  const parsed = parseGoalDraft(
    { ...body, id },
    current.meta.years,
    new Set(current.kpis.map((kpi) => kpi.id)),
    current.goals.map((goal) => goal.id),
  );
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  return { scorecard: { ...current, goals: [...current.goals, parsed.value] }, id: parsed.value.id };
}

function asBody(input: unknown): Record<string, unknown> {
  return input !== null && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
}

export function updateGoal(current: Scorecard, id: string, input: unknown): Scorecard {
  if (!current.goals.some((goal) => goal.id === id)) fail(404, `No goal with id ${id}.`);
  const parsed = parseGoalReplace(input, current.meta.years, new Set(current.kpis.map((kpi) => kpi.id)), id);
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  return { ...current, goals: current.goals.map((goal) => (goal.id === id ? parsed.value : goal)) };
}

export function deleteGoal(current: Scorecard, id: string): Scorecard {
  if (!current.goals.some((goal) => goal.id === id)) fail(404, `No goal with id ${id}.`);
  return { ...current, goals: current.goals.filter((goal) => goal.id !== id) };
}

export function updateMeta(current: Scorecard, input: unknown): Scorecard {
  const parsed = parseMetaPatch(input, current.meta.years);
  if (!parsed.ok) fail(400, parsed.errors.join(" "));
  return { ...current, meta: parsed.value };
}

export type { Goal, Kpi, Series };
