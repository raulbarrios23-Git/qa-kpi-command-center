import { emptyActuals } from "./math.ts";
import { slugify } from "./format.ts";
import {
  DIRECTIONS,
  GOAL_CATEGORIES,
  GOAL_STATUSES,
  KPI_CATEGORIES,
  type AccessRecord,
  type Direction,
  type Goal,
  type KeyResult,
  type Kpi,
  type KpiCategory,
  type Meta,
  type Scorecard,
  type Series,
} from "./types.ts";

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function emptySeries(): Series {
  return { baseline: null, target: null, actuals: emptyActuals() };
}

export function emptyAccess(): AccessRecord {
  return { ownerSub: null, ownerUserId: null, ownerLabel: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, label: string, errors: string[], max: number): string {
  if (typeof value !== "string") {
    errors.push(`${label} must be text.`);
    return "";
  }
  const trimmed = value.trim();
  if (!trimmed) errors.push(`${label} is required.`);
  if (trimmed.length > max) errors.push(`${label} must be ${max} characters or fewer.`);
  return trimmed;
}

function asOptionalString(value: unknown, label: string, errors: string[], max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    errors.push(`${label} must be text.`);
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length > max) errors.push(`${label} must be ${max} characters or fewer.`);
  return trimmed;
}

function asId(value: unknown, label: string, errors: string[]): string {
  const id = asString(value, label, errors, 64);
  if (id && !ID_PATTERN.test(id)) {
    errors.push(`${label} must use lowercase letters, numbers, and hyphens.`);
  }
  return id;
}

function asEnum<T extends string>(value: unknown, label: string, allowed: readonly T[], errors: string[]): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  errors.push(`${label} must be one of: ${allowed.join(", ")}.`);
  return allowed[0] as T;
}

function asYear(value: unknown, label: string, errors: string[]): number {
  const year = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    errors.push(`${label} must be a year from 2000 to 2100.`);
    return 2000;
  }
  return year;
}

function asDate(value: unknown, label: string, errors: string[]): string {
  const text = asString(value, label, errors, 10);
  const match = DATE_PATTERN.exec(text);
  if (!match) {
    errors.push(`${label} must be a YYYY-MM-DD date.`);
    return text;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!valid) errors.push(`${label} is not a real calendar date.`);
  return text;
}

function asHttpUrl(value: unknown, label: string, errors: string[]): string {
  const text = asString(value, label, errors, 300);
  if (!text) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      errors.push(`${label} must start with http:// or https://.`);
    }
  } catch {
    errors.push(`${label} must be a valid URL.`);
  }
  return text;
}

function asFinite(value: unknown, label: string, errors: string[]): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1_000_000_000) {
    errors.push(`${label} must be a finite number or empty.`);
    return null;
  }
  return value;
}

function asPercent(value: unknown, label: string, errors: string[]): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
    errors.push(`${label} must be a whole number from 0 to 100.`);
    return 0;
  }
  return value;
}

function asDecimals(value: unknown, errors: string[]): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 4) {
    errors.push("Decimals must be a whole number from 0 to 4.");
    return 0;
  }
  return value;
}

function parseSeries(value: unknown, label: string, errors: string[]): Series {
  if (!isRecord(value)) {
    errors.push(`${label} must include baseline, target, and 12 actuals.`);
    return emptySeries();
  }
  const baseline = asFinite(value.baseline, `${label} baseline`, errors);
  const target = asFinite(value.target, `${label} target`, errors);
  if (!Array.isArray(value.actuals) || value.actuals.length !== 12) {
    errors.push(`${label} actuals must be 12 months, using null for a month with no report.`);
    return { baseline, target, actuals: emptyActuals() };
  }
  const actuals = value.actuals.map((item, index) => asFinite(item, `${label} month ${index + 1}`, errors));
  return { baseline, target, actuals };
}

function parseMeta(value: unknown, errors: string[]): Meta {
  if (!isRecord(value)) {
    errors.push("Meta is required.");
    return {
      schemaVersion: 1,
      title: "",
      owner: "",
      role: "",
      lede: "",
      asOf: "",
      companionUrl: "",
      companionLabel: "",
      years: [],
    };
  }
  if (value.schemaVersion !== undefined && value.schemaVersion !== 1) {
    errors.push("schemaVersion must be 1.");
  }
  const yearsRaw = Array.isArray(value.years) ? value.years : [];
  if (yearsRaw.length === 0) errors.push("At least one reporting year is required.");
  const years = yearsRaw.map((year, index) => asYear(year, `Year ${index + 1}`, errors));
  if (new Set(years).size !== years.length) errors.push("Reporting years must be unique.");
  return {
    schemaVersion: 1,
    title: asString(value.title, "Title", errors, 80),
    owner: asString(value.owner, "Owner", errors, 80),
    role: asString(value.role, "Role", errors, 80),
    lede: asString(value.lede, "Summary", errors, 500),
    asOf: asDate(value.asOf, "As-of date", errors),
    companionUrl: asHttpUrl(value.companionUrl, "Companion URL", errors),
    companionLabel: asString(value.companionLabel, "Companion label", errors, 80),
    years: [...new Set(years)].sort((a, b) => a - b),
  };
}

function parseKpi(value: unknown, years: number[], errors: string[], indexLabel: string): Kpi {
  if (!isRecord(value)) {
    errors.push(`${indexLabel} must be an object.`);
    return {
      id: "",
      name: "",
      category: "Quality",
      owner: "",
      unit: "",
      direction: "higher",
      decimals: 0,
      description: "",
      notes: "",
      series: {},
    };
  }
  const seriesInput = isRecord(value.series) ? value.series : {};
  const series: Record<string, Series> = {};
  for (const year of years) {
    const key = String(year);
    series[key] = key in seriesInput ? parseSeries(seriesInput[key], `${indexLabel} ${year}`, errors) : emptySeries();
  }
  for (const key of Object.keys(seriesInput)) {
    if (!/^\d{4}$/.test(key) || !years.includes(Number(key))) {
      errors.push(`${indexLabel} has a series for ${key}, which is not a reporting year.`);
    }
  }
  return {
    id: asId(value.id, `${indexLabel} id`, errors),
    name: asString(value.name, `${indexLabel} name`, errors, 80),
    category: asEnum(value.category, `${indexLabel} category`, KPI_CATEGORIES, errors),
    owner: asString(value.owner, `${indexLabel} owner`, errors, 80),
    unit: asString(value.unit, `${indexLabel} unit`, errors, 16),
    direction: asEnum(value.direction, `${indexLabel} direction`, DIRECTIONS, errors),
    decimals: asDecimals(value.decimals, errors),
    description: asOptionalString(value.description, `${indexLabel} description`, errors, 2000),
    notes: asOptionalString(value.notes, `${indexLabel} notes`, errors, 2000),
    series,
  };
}

function parseKeyResult(value: unknown, errors: string[], label: string): KeyResult {
  if (!isRecord(value)) {
    errors.push(`${label} must be an object.`);
    return { id: "", title: "", progress: 0 };
  }
  return {
    id: asId(value.id, `${label} id`, errors),
    title: asString(value.title, `${label} title`, errors, 140),
    progress: asPercent(value.progress, `${label} progress`, errors),
  };
}

function parseGoal(value: unknown, years: number[], kpiIds: Set<string>, errors: string[], indexLabel: string): Goal {
  if (!isRecord(value)) {
    errors.push(`${indexLabel} must be an object.`);
    return {
      id: "",
      year: years[0] ?? 2000,
      title: "",
      description: "",
      category: "Quality",
      owner: "",
      start: "",
      due: "",
      status: "not_started",
      progress: 0,
      kpiIds: [],
      keyResults: [],
    };
  }
  const year = asYear(value.year, `${indexLabel} year`, errors);
  if (!years.includes(year)) errors.push(`${indexLabel} year ${year} is not a reporting year.`);
  const start = asDate(value.start, `${indexLabel} start date`, errors);
  const due = asDate(value.due, `${indexLabel} due date`, errors);
  if (start && due && start > due) errors.push(`${indexLabel} start date must be on or before the due date.`);
  const rawLinks = Array.isArray(value.kpiIds) ? value.kpiIds : [];
  if (rawLinks.length > 20) errors.push(`${indexLabel} can link at most 20 KPIs.`);
  const links = rawLinks.map((id, index) => asId(id, `${indexLabel} linked KPI ${index + 1}`, errors));
  if (new Set(links).size !== links.length) errors.push(`${indexLabel} links the same KPI more than once.`);
  for (const id of links) {
    if (id && !kpiIds.has(id)) errors.push(`${indexLabel} links unknown KPI ${id}.`);
  }
  const rawResults = Array.isArray(value.keyResults) ? value.keyResults : [];
  if (rawResults.length > 20) errors.push(`${indexLabel} can have at most 20 key results.`);
  const keyResults = rawResults.map((item, index) => parseKeyResult(item, errors, `${indexLabel} key result ${index + 1}`));
  if (new Set(keyResults.map((item) => item.id).filter(Boolean)).size !== keyResults.filter((item) => item.id).length) {
    errors.push(`${indexLabel} has duplicate key result ids.`);
  }
  return {
    id: asId(value.id, `${indexLabel} id`, errors),
    year,
    title: asString(value.title, `${indexLabel} title`, errors, 120),
    description: asOptionalString(value.description, `${indexLabel} description`, errors, 2000),
    category: asEnum(value.category, `${indexLabel} category`, GOAL_CATEGORIES, errors),
    owner: asString(value.owner, `${indexLabel} owner`, errors, 80),
    start,
    due,
    status: asEnum(value.status, `${indexLabel} status`, GOAL_STATUSES, errors),
    progress: asPercent(value.progress, `${indexLabel} progress`, errors),
    kpiIds: links,
    keyResults,
  };
}

export function canonicalize(doc: Scorecard): Scorecard {
  const years = [...new Set(doc.meta.years)].sort((a, b) => a - b);
  const kpis = doc.kpis.map((kpi) => {
    const series: Record<string, Series> = {};
    for (const year of years) {
      series[String(year)] = kpi.series[String(year)] ?? emptySeries();
    }
    return { ...kpi, series };
  });
  const known = new Set(kpis.map((kpi) => kpi.id));
  const goals = doc.goals.map((goal) => ({
    ...goal,
    kpiIds: goal.kpiIds.filter((id) => known.has(id)),
  }));
  return {
    schemaVersion: 1,
    meta: { ...doc.meta, schemaVersion: 1, years },
    kpis,
    goals,
  };
}

export function parseScorecard(input: unknown): ParseResult<Scorecard> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Scorecard must be a JSON object."] };
  if (input.schemaVersion !== undefined && input.schemaVersion !== 1) errors.push("schemaVersion must be 1.");
  const meta = parseMeta(input.meta, errors);
  const kpiInput = Array.isArray(input.kpis) ? input.kpis : null;
  const goalInput = Array.isArray(input.goals) ? input.goals : null;
  if (!kpiInput) errors.push("kpis must be an array.");
  if (!goalInput) errors.push("goals must be an array.");
  if ((kpiInput?.length ?? 0) > 100) errors.push("A scorecard can hold at most 100 KPIs.");
  if ((goalInput?.length ?? 0) > 200) errors.push("A scorecard can hold at most 200 goals.");
  const kpis = (kpiInput ?? []).map((kpi, index) => parseKpi(kpi, meta.years, errors, `KPI ${index + 1}`));
  const ids = kpis.map((kpi) => kpi.id).filter(Boolean);
  if (new Set(ids).size !== ids.length) errors.push("KPI ids must be unique.");
  const kpiIds = new Set(ids);
  const goals = (goalInput ?? []).map((goal, index) => parseGoal(goal, meta.years, kpiIds, errors, `Goal ${index + 1}`));
  const goalIds = goals.map((goal) => goal.id).filter(Boolean);
  if (new Set(goalIds).size !== goalIds.length) errors.push("Goal ids must be unique.");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: canonicalize({ schemaVersion: 1, meta, kpis, goals }) };
}

export interface KpiDraft {
  id?: string;
  name: string;
  category: KpiCategory;
  owner: string;
  unit: string;
  direction: Direction;
  decimals: number;
  description: string;
  notes: string;
  series?: Record<string, Series>;
}

export function parseKpiDraft(input: unknown, years: number[], existingIds: readonly string[]): ParseResult<Kpi> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["KPI must be a JSON object."] };
  const name = asString(input.name, "KPI name", errors, 80);
  const requested = typeof input.id === "string" && input.id.trim() ? input.id.trim() : slugify(name);
  const id = requested;
  if (id && !ID_PATTERN.test(id)) errors.push("KPI id must use lowercase letters, numbers, and hyphens.");
  if (existingIds.includes(id)) errors.push(`KPI id ${id} already exists.`);
  const draft = parseKpi({ ...input, id: id || "item" }, years, errors, "KPI");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: draft };
}

export function parseKpiPatch(input: unknown): ParseResult<Omit<Kpi, "id" | "series">> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["KPI must be a JSON object."] };
  const value = {
    name: asString(input.name, "KPI name", errors, 80),
    category: asEnum(input.category, "KPI category", KPI_CATEGORIES, errors),
    owner: asString(input.owner, "KPI owner", errors, 80),
    unit: asString(input.unit, "KPI unit", errors, 16),
    direction: asEnum(input.direction, "KPI direction", DIRECTIONS, errors),
    decimals: asDecimals(input.decimals, errors),
    description: asOptionalString(input.description, "KPI description", errors, 2000),
    notes: asOptionalString(input.notes, "KPI notes", errors, 2000),
  };
  if (errors.length) return { ok: false, errors };
  return { ok: true, value };
}

export function parseSeriesBody(input: unknown): ParseResult<Series> {
  const errors: string[] = [];
  const series = parseSeries(input, "Series", errors);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: series };
}

export function parseYearBody(input: unknown): ParseResult<number> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Year body must be a JSON object."] };
  const year = asYear(input.year, "Year", errors);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: year };
}

export function parseGoalDraft(input: unknown, years: number[], kpiIds: Set<string>, existingIds: readonly string[]): ParseResult<Goal> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Goal must be a JSON object."] };
  const title = typeof input.title === "string" ? input.title : "";
  const requested = typeof input.id === "string" && input.id.trim() ? input.id.trim() : slugify(title);
  if (existingIds.includes(requested)) errors.push(`Goal id ${requested} already exists.`);
  const goal = parseGoal({ ...input, id: requested || "goal" }, years, kpiIds, errors, "Goal");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: goal };
}

export function parseGoalReplace(input: unknown, years: number[], kpiIds: Set<string>, id: string): ParseResult<Goal> {
  const errors: string[] = [];
  const goal = parseGoal(isRecord(input) ? { ...input, id } : input, years, kpiIds, errors, "Goal");
  if (isRecord(input) && typeof input.id === "string" && input.id !== id) {
    errors.push("Goal id in the body must match the URL.");
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { ...goal, id } };
}

export function parseMetaPatch(input: unknown, years: number[]): ParseResult<Meta> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Meta must be a JSON object."] };
  const meta = parseMeta({ ...input, years, schemaVersion: 1 }, errors);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: meta };
}

export function uniqueId(base: string, existing: readonly string[]): string {
  const root = slugify(base);
  if (!existing.includes(root)) return root;
  for (let i = 2; i < 1000; i += 1) {
    const next = `${root}-${i}`.slice(0, 64);
    if (!existing.includes(next)) return next;
  }
  return `${root}-${Date.now()}`.slice(0, 64);
}
