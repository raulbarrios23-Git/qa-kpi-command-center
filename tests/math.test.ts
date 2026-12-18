import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { QUARTERS } from "../src/shared/types.ts";
import { KPI_CATEGORIES } from "../src/shared/types.ts";
import { badRatio, currentPoint, emptyActuals, progressPercent, quarterIndexes, statusVsTarget } from "../src/shared/math.ts";
import { goalProgressAverage, selectGoals, selectRows } from "../src/shared/select.ts";
import { goalsSummary, scorecardSummary } from "../src/shared/summary.ts";
import { parseScorecard } from "../src/shared/validate.ts";
import type { Scorecard } from "../src/shared/types.ts";

const root = resolve(import.meta.dirname, "..");
const raw = JSON.parse(readFileSync(resolve(root, "config/kpis.json"), "utf8")) as unknown;
const parsed = parseScorecard(raw);
if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
const seed: Scorecard = parsed.value;

describe("status versus target", () => {
  it("treats higher and lower directions as opposites", () => {
    expect(statusVsTarget(10, 10, "higher")).toBe("on_track");
    expect(statusVsTarget(10, 10, "lower")).toBe("on_track");
    expect(statusVsTarget(12, 10, "higher")).toBe("on_track");
    expect(statusVsTarget(8, 10, "lower")).toBe("on_track");
    expect(statusVsTarget(8, 10, "higher")).toBe("off_track");
    expect(statusVsTarget(12, 10, "lower")).toBe("off_track");
  });

  it("keeps a 15% band on the bad side of a non-zero target", () => {
    expect(statusVsTarget(85, 100, "higher")).toBe("at_risk");
    expect(statusVsTarget(84, 100, "higher")).toBe("off_track");
    expect(statusVsTarget(115, 100, "lower")).toBe("at_risk");
    expect(statusVsTarget(116, 100, "lower")).toBe("off_track");
  });

  it("uses an absolute band when the target is zero", () => {
    expect(statusVsTarget(0, 0, "lower")).toBe("on_track");
    expect(statusVsTarget(0.15, 0, "lower")).toBe("at_risk");
    expect(statusVsTarget(0.16, 0, "lower")).toBe("off_track");
    expect(statusVsTarget(0, 0, "higher")).toBe("on_track");
    expect(statusVsTarget(-0.15, 0, "higher")).toBe("at_risk");
    expect(statusVsTarget(-0.16, 0, "higher")).toBe("off_track");
    expect(statusVsTarget(1, 0, "higher")).toBe("on_track");
  });

  it("returns no data for missing, empty, and non-finite values", () => {
    expect(statusVsTarget(null, 5, "lower")).toBe("no_data");
    expect(statusVsTarget(5, null, "higher")).toBe("no_data");
    expect(statusVsTarget(null, null, "higher")).toBe("no_data");
    expect(currentPoint([], quarterIndexes("all"))).toEqual({ value: null, monthIndex: null });
    expect(currentPoint(emptyActuals(), quarterIndexes("all"))).toEqual({ value: null, monthIndex: null });
    expect(currentPoint([Number.NaN, null], [0, 1])).toEqual({ value: null, monthIndex: null });
  });

  it("treats zero as a real actual and ignores blank months after it", () => {
    expect(currentPoint([0, null, null], quarterIndexes("Q1"))).toEqual({ value: 0, monthIndex: 0 });
    expect(statusVsTarget(0, 5, "lower")).toBe("on_track");
    expect(statusVsTarget(0, 5, "higher")).toBe("off_track");
  });

  it("uses only the months inside the selected quarter", () => {
    const actuals = [1, 2, 3, 9, null, null, null, null, null, null, null, 4];
    expect(currentPoint(actuals, quarterIndexes("Q2"))).toEqual({ value: 9, monthIndex: 3 });
    expect(currentPoint(actuals, quarterIndexes("Q3"))).toEqual({ value: null, monthIndex: null });
    expect(currentPoint(actuals, quarterIndexes("Q4"))).toEqual({ value: 4, monthIndex: 11 });
    expect(currentPoint(actuals, quarterIndexes("all"))).toEqual({ value: 4, monthIndex: 11 });
  });
});

describe("progress toward the annual target", () => {
  it("clamps overshoot to 100 and a move the wrong way to 0", () => {
    expect(progressPercent(80, 40, 70, "higher")).toBe(100);
    expect(progressPercent(40, 40, 70, "higher")).toBe(0);
    expect(progressPercent(30, 40, 70, "higher")).toBe(0);
    expect(progressPercent(55, 40, 70, "higher")).toBeCloseTo(50);
    expect(progressPercent(4, 10, 4, "lower")).toBe(100);
    expect(progressPercent(12, 10, 4, "lower")).toBe(0);
    expect(progressPercent(7, 10, 4, "lower")).toBeCloseTo(50);
  });

  it("handles a zero gap, a zero baseline, and missing inputs", () => {
    expect(progressPercent(10, 10, 10, "higher")).toBe(100);
    expect(progressPercent(9, 10, 10, "higher")).toBe(0);
    expect(progressPercent(10, 10, 10, "lower")).toBe(100);
    expect(progressPercent(11, 10, 10, "lower")).toBe(0);
    expect(progressPercent(5, 0, 10, "higher")).toBe(50);
    expect(progressPercent(0, 10, 0, "lower")).toBe(100);
    expect(progressPercent(null, 0, 10, "higher")).toBeNull();
    expect(progressPercent(5, null, 10, "higher")).toBeNull();
    expect(progressPercent(5, 0, null, "lower")).toBeNull();
    expect(progressPercent(Number.NaN, 0, 1, "higher")).toBeNull();
  });
});

describe("seed scorecard", () => {
  it("matches the JSON schema and the runtime parser", () => {
    const ajv = new Ajv({ allErrors: true, strict: false });
    ajv.addFormat("date", /^\d{4}-\d{2}-\d{2}$/);
    ajv.addFormat("uri", /^https?:\/\//);
    const schema = JSON.parse(readFileSync(resolve(root, "config/scorecard.schema.json"), "utf8")) as object;
    const validate = ajv.compile(schema);
    expect(validate(raw), JSON.stringify(validate.errors)).toBe(true);
    expect(seed.kpis).toHaveLength(11);
    expect(seed.goals).toHaveLength(14);
  });

  it("classifies the 2026 close and leaves 2027 as a plan year", () => {
    const rows = selectRows(seed, { year: 2026, quarter: "all", category: "All" });
    const status = Object.fromEntries(rows.map((row) => [row.kpi.id, row.status]));
    expect(status).toEqual({
      "escape-rate": "on_track",
      dre: "on_track",
      "automation-coverage": "at_risk",
      "regression-pass": "at_risk",
      "mttd-critical": "off_track",
      "mttr-critical": "at_risk",
      "release-ontime": "at_risk",
      "cycle-time": "at_risk",
      traceability: "off_track",
      "flaky-rate": "off_track",
      "uat-first-pass": "on_track",
    });
    expect(selectRows(seed, { year: 2027, quarter: "all", category: "All" }).every((row) => row.status === "no_data")).toBe(true);
    expect(scorecardSummary(2026, "all", "All", rows)).toBe(
      "In 2026, for the full year, across all categories, 3 of 11 KPIs are on track, 5 are at risk, and 3 are off track. Flaky test rate is 7.4% against a target of 3.0% or lower.",
    );
    expect(scorecardSummary(2027, "all", "All", selectRows(seed, { year: 2027, quarter: "all", category: "All" }))).toBe(
      "In 2027, for the full year, across all categories, no monthly actuals have been reported yet. Annual targets are set for 11 KPIs.",
    );
  });

  it("changes the story for every quarter and category without throwing", () => {
    for (const year of seed.meta.years) {
      for (const quarter of QUARTERS) {
        for (const category of ["All", ...KPI_CATEGORIES]) {
          const rows = selectRows(seed, { year, quarter, category });
          const text = scorecardSummary(year, quarter, category, rows);
          expect(text.length).toBeGreaterThan(20);
          expect(text.startsWith(`In ${year}`)).toBe(true);
        }
      }
    }
    const q1 = selectRows(seed, { year: 2026, quarter: "Q1", category: "Quality" });
    expect(q1.find((row) => row.kpi.id === "escape-rate")?.current).toBe(7.1);
    expect(scorecardSummary(2026, "Q1", "Quality", q1)).toContain("Production defect escape rate is 7.1%");
  });

  it("summarizes department goals, including an empty filter and linked KPI status", () => {
    const goals = selectGoals(seed, { year: 2026, category: "All", status: "All" });
    expect(goalProgressAverage(goals)).toBeCloseTo(597 / 7);
    expect(goalsSummary(2026, "All", goals)).toBe(
      "In 2026, across all goal categories, department progress averages 85%. 3 goals are done, 1 is on track, 2 are at risk, and 1 is off track.",
    );
    const plan = selectGoals(seed, { year: 2027, category: "All", status: "All" });
    expect(goalsSummary(2027, "All", plan)).toBe(
      "In 2027, across all goal categories, department progress averages 0%. All 7 goals are not started.",
    );
    expect(goalsSummary(2026, "Compliance", selectGoals(seed, { year: 2026, category: "Missing", status: "All" }))).toContain("no department goals");
    expect(selectGoals(seed, { year: 2026, category: "People/Team", status: "on_track" })).toHaveLength(1);
    const escape = seed.goals.find((goal) => goal.id === "g2026-escape");
    expect(escape?.kpiIds).toEqual(["escape-rate", "dre"]);
    expect(badRatio(7.4, 3, "lower")).toBeGreaterThan(badRatio(13, 8, "lower") ?? 0);
  });
});
