import { GOAL_STATUS_LABEL } from "../shared/constants.ts";
import { GOAL_CATEGORIES, GOAL_STATUSES } from "../shared/types.ts";
import { formatDate } from "../shared/format.ts";
import { isOverdue, todayIso } from "../shared/math.ts";
import { goalProgressAverage, linkedKpiStatuses, selectGoals } from "../shared/select.ts";
import { goalsSummary } from "../shared/summary.ts";
import type { GoalStatus, Scorecard } from "../shared/types.ts";
import { FilterBar, ProgressBar, StatusPill, SummaryText } from "./widgets.tsx";

export function GoalsPage({
  doc,
  year,
  category,
  status,
  onYear,
  onCategory,
  onStatus,
}: {
  doc: Scorecard;
  year: number;
  category: string;
  status: string;
  onYear: (year: number) => void;
  onCategory: (category: string) => void;
  onStatus: (status: string) => void;
}) {
  const yearGoals = selectGoals(doc, { year, category: "All", status: "All" });
  const visible = selectGoals(doc, { year, category, status });
  const average = goalProgressAverage(yearGoals);
  const today = todayIso();
  const counts = GOAL_STATUSES.map((item) => ({
    status: item,
    count: yearGoals.filter((goal) => goal.status === item).length,
  }));

  return (
    <>
      <section className="panel" aria-labelledby="dept-heading">
        <h2 id="dept-heading">QA Department Goals</h2>
        <p className="section-note">
          Goal status is the owner’s judgment. Linked KPI chips show the calculated status for that goal’s year, using the latest actual against the annual target.
        </p>
        <div className="summary-grid" data-testid="goal-summary">
          <article className="stat overall">
            <p className="stat-label">{year} department progress</p>
            <p className="stat-value">{average === null ? "—" : `${Math.round(average)}%`}</p>
            <p className="stat-detail">{yearGoals.length === 1 ? "1 goal" : `${yearGoals.length} goals`}</p>
          </article>
          {counts.map((item) => (
            <article key={item.status} className="stat">
              <StatusPill status={item.status} kind="goal" />
              <p className="stat-value">{item.count}</p>
            </article>
          ))}
        </div>
      </section>
      <div className="filter-bar">
        <FilterBar
          legend="Year"
          name="goal-year"
          value={String(year)}
          options={doc.meta.years.map((item) => ({ value: String(item), label: String(item) }))}
          onChange={(value) => onYear(Number(value))}
        />
        <FilterBar
          legend="Category"
          name="goal-category"
          value={category}
          options={[{ value: "All", label: "All" }, ...GOAL_CATEGORIES.map((item) => ({ value: item, label: item }))]}
          onChange={onCategory}
        />
        <FilterBar
          legend="Status"
          name="goal-status"
          value={status}
          options={[{ value: "All", label: "All" }, ...GOAL_STATUSES.map((item) => ({ value: item, label: GOAL_STATUS_LABEL[item] }))]}
          onChange={onStatus}
        />
      </div>
      <SummaryText text={goalsSummary(year, category, visible)} />
      <p className="cue" data-testid="goal-count">
        Showing {visible.length} of {yearGoals.length} {year} goals. The totals above stay on the full year.
      </p>
      <div className="goal-list">
        {visible.map((goal) => {
          const links = linkedKpiStatuses(doc, goal);
          return (
            <article key={goal.id} className="goal-card" data-testid={`goal-${goal.id}`}>
              <div className="goal-top">
                <div>
                  <p className="eyebrow">{goal.category}</p>
                  <h3>{goal.title}</h3>
                </div>
                <div className="goal-badges">
                  <StatusPill status={goal.status} kind="goal" />
                  {isOverdue(goal.status, goal.due, today) ? <span className="overdue">Overdue</span> : null}
                </div>
              </div>
              {goal.description ? <p>{goal.description}</p> : null}
              <dl className="meta-grid">
                <div>
                  <dt>Owner</dt>
                  <dd>{goal.owner}</dd>
                </div>
                <div>
                  <dt>Start</dt>
                  <dd>{formatDate(goal.start)}</dd>
                </div>
                <div>
                  <dt>Due</dt>
                  <dd>{formatDate(goal.due)}</dd>
                </div>
              </dl>
              <ProgressBar value={goal.progress} label="Goal progress" />
              <h4>Linked KPIs</h4>
              {links.length === 0 ? (
                <p className="muted">No KPIs linked. This goal is tracked through its key results.</p>
              ) : (
                <ul className="chip-list">
                  {links.map((link) => (
                    <li key={link.id}>
                      <a className="chip" href={`#/scorecard?year=${goal.year}&kpi=${link.id}`}>
                        <span>{link.name}</span>
                        <StatusPill status={link.status} kind="kpi" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <h4>Milestones and key results</h4>
              {goal.keyResults.length === 0 ? (
                <p className="muted">No key results yet.</p>
              ) : (
                <ul className="kr-list">
                  {goal.keyResults.map((item) => (
                    <li key={item.id}>
                      <div className="kr-top">
                        <span>{item.title}</span>
                        {item.progress === 100 ? <StatusPill status="done" kind="goal" /> : null}
                      </div>
                      <ProgressBar value={item.progress} label={`${item.title} progress`} />
                    </li>
                  ))}
                </ul>
              )}
            </article>
          );
        })}
      </div>
      {visible.length === 0 ? <p className="empty">No department goals match this filter.</p> : null}
    </>
  );
}

export function isGoalStatus(value: string): value is GoalStatus {
  return (GOAL_STATUSES as readonly string[]).includes(value);
}
