import { useMemo, useState } from "react";
import { MONTHS, MONTH_NAMES, QUARTER_LABEL } from "../shared/constants.ts";
import { KPI_CATEGORIES } from "../shared/types.ts";
import { formatMeasure, formatTarget } from "../shared/format.ts";
import { isOverdue, progressPercent, statusVsTarget, todayIso } from "../shared/math.ts";
import { GOAL_STATUS_RANK, KPI_STATUS_RANK } from "../shared/constants.ts";
import { linkedKpiStatuses, selectGoals, selectRows } from "../shared/select.ts";
import { goalsSummary, pointSentence, scorecardSummary } from "../shared/summary.ts";
import type { KpiRow, Quarter, Scorecard } from "../shared/types.ts";
import { Dialog } from "./dialog.tsx";
import { FilterBar, ProgressBar, Sparkline, StatusPill, SummaryText, TrendChart } from "./widgets.tsx";

type SortKey = "name" | "category" | "owner" | "current" | "status" | "progress";

export function ScorecardPage({
  doc,
  year,
  quarter,
  category,
  kpiId,
  onYear,
  onQuarter,
  onCategory,
  onKpi,
}: {
  doc: Scorecard;
  year: number;
  quarter: Quarter;
  category: string;
  kpiId: string | null;
  onYear: (year: number) => void;
  onQuarter: (quarter: Quarter) => void;
  onCategory: (category: string) => void;
  onKpi: (id: string | null) => void;
}) {
  const rows = useMemo(() => selectRows(doc, { year, quarter, category }), [doc, year, quarter, category]);
  const summary = scorecardSummary(year, quarter, category, rows);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "status", dir: "asc" });
  const selected = rows.find((row) => row.kpi.id === kpiId) ?? null;
  const yearGoals = selectGoals(doc, { year, category: "All", status: "All" });
  const attention = [...yearGoals].sort((a, b) => GOAL_STATUS_RANK[a.status] - GOAL_STATUS_RANK[b.status] || a.title.localeCompare(b.title)).slice(0, 3);
  const today = todayIso();

  function toggle(key: SortKey) {
    setSort((current) => (current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  const sorted = [...rows].sort((a, b) => compareRows(a, b, sort.key) * (sort.dir === "asc" ? 1 : -1));

  return (
    <>
      <div className="filter-bar">
        <FilterBar
          legend="Year"
          name="year"
          value={String(year)}
          options={doc.meta.years.map((item) => ({ value: String(item), label: String(item) }))}
          onChange={(value) => onYear(Number(value))}
        />
        <FilterBar
          legend="Quarter"
          name="quarter"
          value={quarter}
          options={(["all", "Q1", "Q2", "Q3", "Q4"] as const).map((item) => ({ value: item, label: QUARTER_LABEL[item] }))}
          onChange={(value) => onQuarter(value as Quarter)}
        />
        <FilterBar
          legend="Category"
          name="category"
          value={category}
          options={[{ value: "All", label: "All" }, ...KPI_CATEGORIES.map((item) => ({ value: item, label: item }))]}
          onChange={onCategory}
        />
      </div>
      <p className="cue">
        Status and progress use the latest actual in the selected period, compared with the annual target. Color is never the only cue. Orange marks the selected filter or the open KPI.
      </p>
      <SummaryText text={summary} />
      <div className="kpi-grid" data-testid="kpi-grid" data-count={rows.length}>
        {rows.map((row) => (
          <button
            key={row.kpi.id}
            type="button"
            className={row.kpi.id === kpiId ? "kpi-card selected" : "kpi-card"}
            data-testid={`kpi-${row.kpi.id}`}
            aria-expanded={row.kpi.id === kpiId}
            onClick={() => onKpi(row.kpi.id)}
          >
            <span className="kpi-top">
              <span className="kpi-label">{row.kpi.name}</span>
              <StatusPill status={row.status} kind="kpi" />
            </span>
            <span className="kpi-value">
              <span className="num">{row.current === null ? "—" : formatMeasure(row.current, "", row.kpi.decimals)}</span>
              {row.current !== null && row.kpi.unit ? <span className="unit">{row.kpi.unit === "%" ? "%" : row.kpi.unit}</span> : null}
            </span>
            <span className="kpi-meta">
              {row.monthIndex !== null ? `${MONTHS[row.monthIndex]} ${year}` : "No actual in this period"}
              <span aria-hidden="true"> · </span>
              {formatTarget(row.series.target, row.kpi.unit, row.kpi.decimals, row.kpi.direction)}
            </span>
            <Sparkline actuals={row.series.actuals.map((value, index) => (quarter === "all" || inQuarter(index, quarter) ? value : null))} />
            <ProgressBar value={row.progress} label="Toward annual target" />
            <span className="owner-line">{row.kpi.owner}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? <p className="empty">No KPIs match this filter.</p> : null}

      <section className="panel" aria-labelledby="table-heading">
        <h2 id="table-heading">Scorecard table</h2>
        <div className="table-wrap">
          <table>
            <caption className="sr-only">{summary}</caption>
            <thead>
              <tr>
                <SortHeader label="KPI" sortKey="name" sort={sort} onSort={toggle} />
                <SortHeader label="Category" sortKey="category" sort={sort} onSort={toggle} />
                <SortHeader label="Owner" sortKey="owner" sort={sort} onSort={toggle} />
                <SortHeader label="Current" sortKey="current" sort={sort} onSort={toggle} />
                <th scope="col">Target</th>
                <SortHeader label="Status" sortKey="status" sort={sort} onSort={toggle} />
                <SortHeader label="Progress" sortKey="progress" sort={sort} onSort={toggle} />
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr key={row.kpi.id} className={row.kpi.id === kpiId ? "selected-row" : undefined}>
                  <th scope="row">
                    <button type="button" className="linkish" onClick={() => onKpi(row.kpi.id)}>
                      {row.kpi.name}
                    </button>
                  </th>
                  <td>{row.kpi.category}</td>
                  <td>{row.kpi.owner}</td>
                  <td>{formatMeasure(row.current, row.kpi.unit, row.kpi.decimals)}</td>
                  <td>{formatTarget(row.series.target, row.kpi.unit, row.kpi.decimals, row.kpi.direction)}</td>
                  <td>
                    <StatusPill status={row.status} kind="kpi" />
                  </td>
                  <td>{row.progress === null ? "—" : `${Math.round(row.progress)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" aria-labelledby="goals-strip-heading">
        <div className="section-head">
          <h2 id="goals-strip-heading">QA Department Goals</h2>
          <a className="button" href={`#/goals?year=${year}`}>
            Open department goals
          </a>
        </div>
        <p className="section-note">{goalsSummary(year, "All", yearGoals)} This strip follows the year, not the KPI category filter.</p>
        <ul className="attention">
          {attention.map((goal) => {
            const links = linkedKpiStatuses(doc, goal);
            return (
              <li key={goal.id}>
                <div className="attention-top">
                  <a href={`#/goals?year=${year}`}>{goal.title}</a>
                  <StatusPill status={goal.status} kind="goal" />
                  {isOverdue(goal.status, goal.due, today) ? <span className="overdue">Overdue</span> : null}
                </div>
                <ProgressBar value={goal.progress} label="Goal progress" />
                <p className="linked">
                  {links.length === 0
                    ? "No linked KPIs"
                    : links.map((link) => `${link.name}: ${link.status.replaceAll("_", " ")}`).join(" · ")}
                </p>
              </li>
            );
          })}
        </ul>
        {yearGoals.length === 0 ? <p className="empty">No department goals for {year}.</p> : null}
      </section>

      {selected ? (
        <KpiDialog row={selected} quarter={quarter} doc={doc} onClose={() => onKpi(null)} />
      ) : null}
    </>
  );
}

function KpiDialog({
  row,
  quarter,
  doc,
  onClose,
}: {
  row: KpiRow;
  quarter: Quarter;
  doc: Scorecard;
  onClose: () => void;
}) {
  const [selectedMonth, setSelectedMonth] = useState<number | null>(row.monthIndex);
  const active = selectedMonth === null ? row : monthSnapshot(row, selectedMonth);
  const linkedGoals = doc.goals.filter((goal) => goal.year === row.year && goal.kpiIds.includes(row.kpi.id));

  return (
    <Dialog title={row.kpi.name} onClose={onClose}>
      <div className="drawer-body">
        <div className="drawer-identity">
          <StatusPill status={active.status} kind="kpi" />
          <span>{row.kpi.category}</span>
          <span>{row.kpi.owner}</span>
          <span>{row.kpi.direction === "lower" ? "Lower is better" : "Higher is better"}</span>
        </div>
        <p className="drawer-value">
          <span className="num">{formatMeasure(active.current, "", row.kpi.decimals)}</span>
          {active.current !== null && row.kpi.unit ? <span className="unit">{row.kpi.unit === "%" ? "%" : row.kpi.unit}</span> : null}
        </p>
        <p data-testid="point-sentence">{pointSentence(active)}</p>
        <p className="muted">
          Baseline {formatMeasure(row.series.baseline, row.kpi.unit, row.kpi.decimals)}. {formatTarget(row.series.target, row.kpi.unit, row.kpi.decimals, row.kpi.direction)}.
        </p>
        <ProgressBar value={active.progress} label="Toward annual target" />
        <div className="legend" aria-hidden="false">
          <span><i className="swatch actual" /> Actual, solid</span>
          <span><i className="swatch target" /> Target, dashed</span>
          <span><i className="swatch baseline" /> Baseline, dotted</span>
        </div>
        <TrendChart
          actuals={row.series.actuals}
          target={row.series.target}
          baseline={row.series.baseline}
          decimals={row.kpi.decimals}
          selected={selectedMonth}
          onSelect={setSelectedMonth}
        />
        <div className="table-wrap">
          <table>
            <caption>Monthly actuals for {row.year}. Choose a month to read it against the annual target.</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Actual</th>
                <th scope="col">Vs annual target</th>
              </tr>
            </thead>
            <tbody>
              {MONTH_NAMES.map((month, index) => {
                const inPeriod = quarter === "all" || inQuarter(index, quarter);
                const value = row.series.actuals[index] ?? null;
                const preview = monthSnapshot(row, index);
                return (
                  <tr key={month} className={selectedMonth === index ? "selected-row" : inPeriod ? undefined : "dim-row"}>
                    <th scope="row">
                      <button type="button" className="linkish" onClick={() => setSelectedMonth(index)} disabled={value === null}>
                        {month}
                        {selectedMonth === index ? <span className="selected-flag">Selected</span> : null}
                        {inPeriod ? null : <span className="sr-only"> outside the selected period</span>}
                      </button>
                    </th>
                    <td>{formatMeasure(value, row.kpi.unit, row.kpi.decimals)}</td>
                    <td>{value !== null ? <StatusPill status={preview.status} kind="kpi" /> : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {row.kpi.description ? (
          <section>
            <h3>How this KPI is defined</h3>
            <p>{row.kpi.description}</p>
          </section>
        ) : null}
        {row.kpi.notes ? (
          <section>
            <h3>Notes and initiatives</h3>
            <p>{row.kpi.notes}</p>
          </section>
        ) : null}
        <section>
          <h3>Linked department goals</h3>
          {linkedGoals.length === 0 ? <p>No department goal links to this KPI in {row.year}.</p> : (
            <ul className="plain-list">
              {linkedGoals.map((goal) => (
                <li key={goal.id}>
                  <a href={`#/goals?year=${goal.year}`}>{goal.title}</a>
                  <StatusPill status={goal.status} kind="goal" />
                  <span>{goal.progress}%</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Dialog>
  );
}

function monthSnapshot(row: KpiRow, monthIndex: number): KpiRow {
  const raw = row.series.actuals[monthIndex];
  const current = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
  return {
    ...row,
    current,
    monthIndex: current === null ? null : monthIndex,
    status: statusVsTarget(current, row.series.target, row.kpi.direction),
    progress: progressPercent(current, row.series.baseline, row.series.target, row.kpi.direction),
  };
}

function inQuarter(index: number, quarter: Quarter): boolean {
  if (quarter === "Q1") return index <= 2;
  if (quarter === "Q2") return index >= 3 && index <= 5;
  if (quarter === "Q3") return index >= 6 && index <= 8;
  if (quarter === "Q4") return index >= 9;
  return true;
}

function compareRows(a: KpiRow, b: KpiRow, key: SortKey): number {
  if (key === "name") return a.kpi.name.localeCompare(b.kpi.name);
  if (key === "category") return a.kpi.category.localeCompare(b.kpi.category) || a.kpi.name.localeCompare(b.kpi.name);
  if (key === "owner") return a.kpi.owner.localeCompare(b.kpi.owner) || a.kpi.name.localeCompare(b.kpi.name);
  if (key === "current") return (a.current ?? Number.POSITIVE_INFINITY) - (b.current ?? Number.POSITIVE_INFINITY);
  if (key === "progress") return (a.progress ?? -1) - (b.progress ?? -1);
  return KPI_STATUS_RANK[a.status] - KPI_STATUS_RANK[b.status] || a.kpi.name.localeCompare(b.kpi.name);
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onSort: (key: SortKey) => void;
}) {
  const active = sort.key === sortKey;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="sort-button" onClick={() => onSort(sortKey)}>
        {label}
        <span aria-hidden="true">{active ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}</span>
      </button>
    </th>
  );
}
