import { useEffect, useMemo, useState } from "react";
import { GOAL_STATUS_LABEL, MONTHS } from "../shared/constants.ts";
import { GOAL_CATEGORIES, GOAL_STATUSES, KPI_CATEGORIES } from "../shared/types.ts";
import { slugify } from "../shared/format.ts";
import type { Direction, Goal, GoalCategory, GoalStatus, Kpi, KpiCategory, Scorecard, Series } from "../shared/types.ts";
import { mutate, type Session } from "./api.ts";

type AdminTab = "kpis" | "goals" | "data";

export function AdminPage({
  doc,
  session,
  mode,
  year,
  tab,
  onTab,
  onYear,
  onSaved,
}: {
  doc: Scorecard;
  session: Session;
  mode: "api" | "static";
  year: number;
  tab: AdminTab;
  onTab: (tab: AdminTab) => void;
  onYear: (year: number) => void;
  onSaved: (doc: Scorecard) => void;
}) {
  return (
    <section className="panel" aria-labelledby="admin-heading">
      <h2 id="admin-heading">Admin</h2>
      <p className="section-note" data-testid="admin-mode">
        {mode === "static"
          ? session.writeBlock
          : session.canWrite
            ? `Signed in for edits${session.viewer ? ` as ${session.viewer}` : ""}. Saves persist in ${persistenceLabel(session.persistence)}.`
            : session.writeBlock}
      </p>
      {mode === "static" ? (
        <div className="callout">
          <p>
            GitHub Pages serves this demo from the <code>docs/</code> folder on <code>main</code>. Update numbers in <code>config/kpis.json</code> — KPIs are in <code>kpis</code> and department goals are in <code>goals</code> — then run <code>npm run build</code>.
          </p>
          <p>The hosted Grok Build app writes to Postgres. The first signed-in person to save becomes the editor. No password is stored in this repo.</p>
        </div>
      ) : null}
      <div className="subnav" role="tablist" aria-label="Admin sections">
        {(
          [
            ["kpis", "KPIs"],
            ["goals", "Department goals"],
            ["data", "Years and data"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "subnav-item selected" : "subnav-item"} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "kpis" ? <KpiAdmin doc={doc} year={year} canWrite={session.canWrite} onYear={onYear} onSaved={onSaved} /> : null}
      {tab === "goals" ? <GoalAdmin doc={doc} year={year} canWrite={session.canWrite} onYear={onYear} onSaved={onSaved} /> : null}
      {tab === "data" ? <DataAdmin doc={doc} canWrite={session.canWrite} onSaved={onSaved} /> : null}
    </section>
  );
}

function persistenceLabel(value: string): string {
  if (value === "postgres") return "Postgres";
  if (value === "file") return "the local scorecard file";
  if (value === "memory") return "memory";
  return "this session";
}

function KpiAdmin({
  doc,
  year,
  canWrite,
  onYear,
  onSaved,
}: {
  doc: Scorecard;
  year: number;
  canWrite: boolean;
  onYear: (year: number) => void;
  onSaved: (doc: Scorecard) => void;
}) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const kpi = editing && editing !== "new" ? doc.kpis.find((item) => item.id === editing) ?? null : null;
  return (
    <div className="admin-split">
      <div>
        <div className="section-head">
          <h3>KPIs</h3>
          <button type="button" className="button primary" disabled={!canWrite} onClick={() => setEditing("new")}>
            Add KPI
          </button>
        </div>
        <ul className="edit-list">
          {doc.kpis.map((item) => (
            <li key={item.id}>
              <button type="button" className={editing === item.id ? "edit-link selected" : "edit-link"} onClick={() => setEditing(item.id)}>
                <span>{item.name}</span>
                <span className="muted">{item.category}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {editing === "new" ? (
        <KpiForm doc={doc} year={year} canWrite={canWrite} onYear={onYear} onSaved={onSaved} onDone={(id) => setEditing(id)} />
      ) : kpi ? (
        <KpiForm key={kpi.id} doc={doc} kpi={kpi} year={year} canWrite={canWrite} onYear={onYear} onSaved={onSaved} onDone={() => setEditing(null)} />
      ) : (
        <p className="muted">Choose a KPI to edit its owner, target, and monthly actuals, or add one.</p>
      )}
    </div>
  );
}

function KpiForm({
  doc,
  kpi,
  year,
  canWrite,
  onYear,
  onSaved,
  onDone,
}: {
  doc: Scorecard;
  kpi?: Kpi;
  year: number;
  canWrite: boolean;
  onYear: (year: number) => void;
  onSaved: (doc: Scorecard) => void;
  onDone: (id: string | null) => void;
}) {
  const series = kpi?.series[String(year)];
  const [name, setName] = useState(kpi?.name ?? "");
  const [category, setCategory] = useState<KpiCategory>(kpi?.category ?? "Quality");
  const [owner, setOwner] = useState(kpi?.owner ?? doc.meta.owner);
  const [unit, setUnit] = useState(kpi?.unit ?? "%");
  const [direction, setDirection] = useState<Direction>(kpi?.direction ?? "higher");
  const [decimals, setDecimals] = useState(String(kpi?.decimals ?? 1));
  const [description, setDescription] = useState(kpi?.description ?? "");
  const [notes, setNotes] = useState(kpi?.notes ?? "");
  const [baseline, setBaseline] = useState(numberInput(series?.baseline));
  const [target, setTarget] = useState(numberInput(series?.target));
  const [actuals, setActuals] = useState<string[]>(monthInputs(series));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next = kpi?.series[String(year)];
    setBaseline(numberInput(next?.baseline));
    setTarget(numberInput(next?.target));
    setActuals(monthInputs(next));
  }, [kpi, year]);

  const fields = useMemo(
    () => ({
      name,
      category,
      owner,
      unit,
      direction,
      decimals: Number(decimals),
      description,
      notes,
    }),
    [name, category, owner, unit, direction, decimals, description, notes],
  );

  async function save() {
    setError(null);
    setMessage(null);
    const seriesBody = readSeries(baseline, target, actuals);
    if (typeof seriesBody === "string") {
      setError(seriesBody);
      return;
    }
    if (!Number.isInteger(fields.decimals) || fields.decimals < 0 || fields.decimals > 4) {
      setError("Decimals must be a whole number from 0 to 4.");
      return;
    }
    setSaving(true);
    try {
      if (!kpi) {
        const created = await mutate("/api/kpis", "POST", {
          ...fields,
          series: { [String(year)]: seriesBody },
        });
        onSaved(created.scorecard);
        setMessage("KPI added.");
        onDone(created.id ?? null);
      } else {
        await mutate(`/api/kpis/${kpi.id}`, "PUT", fields);
        const saved = await mutate(`/api/kpis/${kpi.id}/years/${year}`, "PUT", seriesBody);
        onSaved(saved.scorecard);
        setMessage(`Saved ${year} actuals for ${name}.`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!kpi || !window.confirm(`Remove ${kpi.name}? Goals will unlink it.`)) return;
    setSaving(true);
    try {
      const saved = await mutate(`/api/kpis/${kpi.id}`, "DELETE");
      onSaved(saved.scorecard);
      onDone(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Remove failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="editor"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>{kpi ? `Edit ${kpi.name}` : "New KPI"}</h3>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {message ? <p className="form-ok" role="status">{message}</p> : null}
      <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} required disabled={!canWrite} /></label>
      <div className="form-row">
        <label className="field">
          <span>Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value as KpiCategory)} disabled={!canWrite}>
            {KPI_CATEGORIES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Direction</span>
          <select value={direction} onChange={(event) => setDirection(event.target.value as Direction)} disabled={!canWrite}>
            <option value="higher">Higher is better</option>
            <option value="lower">Lower is better</option>
          </select>
        </label>
      </div>
      <div className="form-row">
        <label className="field"><span>Owner</span><input value={owner} onChange={(event) => setOwner(event.target.value)} required disabled={!canWrite} /></label>
        <label className="field"><span>Unit</span><input value={unit} onChange={(event) => setUnit(event.target.value)} required disabled={!canWrite} /></label>
        <label className="field"><span>Decimals</span><input inputMode="numeric" value={decimals} onChange={(event) => setDecimals(event.target.value)} disabled={!canWrite} /></label>
      </div>
      <label className="field"><span>Definition</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} disabled={!canWrite} /></label>
      <label className="field"><span>Notes and initiatives</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} disabled={!canWrite} /></label>
      <label className="field">
        <span>Reporting year</span>
        <select
          value={year}
          onChange={(event) => {
            onYear(Number(event.target.value));
          }}
          disabled={!canWrite}
        >
          {doc.meta.years.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <div className="form-row">
        <label className="field"><span>{year} baseline</span><input inputMode="decimal" value={baseline} onChange={(event) => setBaseline(event.target.value)} disabled={!canWrite} aria-label={`${year} baseline`} /></label>
        <label className="field"><span>{year} target</span><input inputMode="decimal" value={target} onChange={(event) => setTarget(event.target.value)} disabled={!canWrite} aria-label={`${year} target`} /></label>
      </div>
      <div className="months">
        {MONTHS.map((month, index) => (
          <label key={month} className="field">
            <span>{month}</span>
            <input
              inputMode="decimal"
              aria-label={`${month} ${year} actual`}
              value={actuals[index] ?? ""}
              disabled={!canWrite}
              onChange={(event) => {
                const next = actuals.slice();
                next[index] = event.target.value;
                setActuals(next);
              }}
            />
          </label>
        ))}
      </div>
      <p className="muted">Leave a month blank when it has not been reported. Zero is a real actual.</p>
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={!canWrite || saving}>{saving ? "Saving" : kpi ? "Save KPI" : "Add KPI"}</button>
        {kpi ? <button type="button" className="button danger" disabled={!canWrite || saving} onClick={() => void remove()}>Remove KPI</button> : null}
      </div>
    </form>
  );
}

function GoalAdmin({
  doc,
  year,
  canWrite,
  onYear,
  onSaved,
}: {
  doc: Scorecard;
  year: number;
  canWrite: boolean;
  onYear: (year: number) => void;
  onSaved: (doc: Scorecard) => void;
}) {
  const goals = doc.goals.filter((goal) => goal.year === year);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const goal = editing && editing !== "new" ? doc.goals.find((item) => item.id === editing) ?? null : null;
  return (
    <div className="admin-split">
      <div>
        <div className="section-head">
          <h3>{year} goals</h3>
          <button type="button" className="button primary" disabled={!canWrite} onClick={() => setEditing("new")}>Add goal</button>
        </div>
        <label className="field">
          <span>Year</span>
          <select value={year} onChange={(event) => onYear(Number(event.target.value))}>
            {doc.meta.years.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <ul className="edit-list">
          {goals.map((item) => (
            <li key={item.id}>
              <button type="button" className={editing === item.id ? "edit-link selected" : "edit-link"} onClick={() => setEditing(item.id)}>
                <span>{item.title}</span>
                <span className="muted">{GOAL_STATUS_LABEL[item.status]} · {item.progress}%</span>
              </button>
            </li>
          ))}
        </ul>
        {goals.length === 0 ? <p className="muted">No goals for {year} yet.</p> : null}
      </div>
      {editing === "new" ? (
        <GoalForm doc={doc} year={year} canWrite={canWrite} onSaved={onSaved} onDone={(id) => setEditing(id)} />
      ) : goal ? (
        <GoalForm key={goal.id} doc={doc} goal={goal} year={goal.year} canWrite={canWrite} onSaved={onSaved} onDone={() => setEditing(null)} />
      ) : (
        <p className="muted">Choose a goal to edit its status, progress, linked KPIs, and key results.</p>
      )}
    </div>
  );
}

interface DraftResult {
  id: string;
  title: string;
  progress: string;
}

function GoalForm({
  doc,
  goal,
  year,
  canWrite,
  onSaved,
  onDone,
}: {
  doc: Scorecard;
  goal?: Goal;
  year: number;
  canWrite: boolean;
  onSaved: (doc: Scorecard) => void;
  onDone: (id: string | null) => void;
}) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [category, setCategory] = useState<GoalCategory>(goal?.category ?? "Quality");
  const [owner, setOwner] = useState(goal?.owner ?? doc.meta.owner);
  const [start, setStart] = useState(goal?.start ?? `${year}-01-06`);
  const [due, setDue] = useState(goal?.due ?? `${year}-12-15`);
  const [status, setStatus] = useState<GoalStatus>(goal?.status ?? "not_started");
  const [progress, setProgress] = useState(String(goal?.progress ?? 0));
  const [kpiIds, setKpiIds] = useState<string[]>(goal?.kpiIds ?? []);
  const [keyResults, setKeyResults] = useState<DraftResult[]>(
    goal?.keyResults.map((item) => ({ id: item.id, title: item.title, progress: String(item.progress) })) ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function payload() {
    const progressNumber = Number(progress);
    if (!Number.isInteger(progressNumber) || progressNumber < 0 || progressNumber > 100) {
      return "Goal progress must be a whole number from 0 to 100.";
    }
    const results = keyResults.map((item) => {
      const value = Number(item.progress);
      return {
        id: item.id || slugify(item.title),
        title: item.title.trim(),
        progress: value,
      };
    });
    if (results.some((item) => !item.title)) return "Every key result needs a title.";
    if (results.some((item) => !Number.isInteger(item.progress) || item.progress < 0 || item.progress > 100)) {
      return "Key result progress must be a whole number from 0 to 100.";
    }
    const ids = results.map((item) => item.id);
    if (new Set(ids).size !== ids.length) return "Key result ids must be unique. Rename one of the titles.";
    return {
      year: goal?.year ?? year,
      title,
      description,
      category,
      owner,
      start,
      due,
      status,
      progress: progressNumber,
      kpiIds,
      keyResults: results,
    };
  }

  async function save() {
    setError(null);
    setMessage(null);
    const body = payload();
    if (typeof body === "string") {
      setError(body);
      return;
    }
    setSaving(true);
    try {
      const saved = goal
        ? await mutate(`/api/goals/${goal.id}`, "PUT", { ...body, id: goal.id })
        : await mutate("/api/goals", "POST", body);
      onSaved(saved.scorecard);
      setMessage(goal ? "Goal saved." : "Goal added.");
      if (!goal) onDone(saved.id ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!goal || !window.confirm(`Remove ${goal.title}?`)) return;
    setSaving(true);
    try {
      const saved = await mutate(`/api/goals/${goal.id}`, "DELETE");
      onSaved(saved.scorecard);
      onDone(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Remove failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="editor"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>{goal ? `Edit ${goal.title}` : "New department goal"}</h3>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {message ? <p className="form-ok" role="status">{message}</p> : null}
      <label className="field"><span>Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} required disabled={!canWrite} /></label>
      <label className="field"><span>Description</span><textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} disabled={!canWrite} /></label>
      <div className="form-row">
        <label className="field">
          <span>Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value as GoalCategory)} disabled={!canWrite}>
            {GOAL_CATEGORIES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value as GoalStatus)} disabled={!canWrite}>
            {GOAL_STATUSES.map((item) => <option key={item} value={item}>{GOAL_STATUS_LABEL[item]}</option>)}
          </select>
        </label>
        <label className="field"><span>Progress %</span><input inputMode="numeric" value={progress} onChange={(event) => setProgress(event.target.value)} disabled={!canWrite} /></label>
      </div>
      <div className="form-row">
        <label className="field"><span>Owner</span><input value={owner} onChange={(event) => setOwner(event.target.value)} required disabled={!canWrite} /></label>
        <label className="field"><span>Start</span><input type="date" value={start} onChange={(event) => setStart(event.target.value)} required disabled={!canWrite} /></label>
        <label className="field"><span>Due</span><input type="date" value={due} onChange={(event) => setDue(event.target.value)} required disabled={!canWrite} /></label>
      </div>
      <fieldset className="field" disabled={!canWrite}>
        <legend>Linked KPIs</legend>
        <div className="check-grid">
          {doc.kpis.map((item) => (
            <label key={item.id} className="check">
              <input
                type="checkbox"
                checked={kpiIds.includes(item.id)}
                onChange={() => setKpiIds((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])}
              />
              <span>{item.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="section-head">
        <h4>Milestones and key results</h4>
        <button
          type="button"
          className="button"
          disabled={!canWrite}
          onClick={() => setKeyResults((current) => [...current, { id: `kr-${Math.random().toString(36).slice(2, 8)}`, title: "", progress: "0" }])}
        >
          Add key result
        </button>
      </div>
      {keyResults.map((item, index) => (
        <div key={item.id} className="kr-edit">
          <label className="field">
            <span>Title</span>
            <input value={item.title} disabled={!canWrite} aria-label={`Key result ${index + 1} title`} onChange={(event) => updateResult(index, { title: event.target.value })} />
          </label>
          <label className="field">
            <span>Progress %</span>
            <input inputMode="numeric" value={item.progress} disabled={!canWrite} aria-label={`Key result ${index + 1} progress`} onChange={(event) => updateResult(index, { progress: event.target.value })} />
          </label>
          <button type="button" className="button danger" disabled={!canWrite} onClick={() => setKeyResults((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
            Remove
          </button>
        </div>
      ))}
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={!canWrite || saving}>{saving ? "Saving" : goal ? "Save goal" : "Add goal"}</button>
        {goal ? <button type="button" className="button danger" disabled={!canWrite || saving} onClick={() => void remove()}>Remove goal</button> : null}
      </div>
    </form>
  );

  function updateResult(index: number, patch: Partial<DraftResult>) {
    setKeyResults((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  }
}

function DataAdmin({
  doc,
  canWrite,
  onSaved,
}: {
  doc: Scorecard;
  canWrite: boolean;
  onSaved: (doc: Scorecard) => void;
}) {
  const [year, setYear] = useState(String(Math.max(...doc.meta.years) + 1));
  const [asOf, setAsOf] = useState(doc.meta.asOf);
  const [lede, setLede] = useState(doc.meta.lede);
  const [title, setTitle] = useState(doc.meta.title);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [importText, setImportText] = useState("");

  async function addYear() {
    setError(null);
    setMessage(null);
    try {
      const saved = await mutate("/api/years", "POST", { year: Number(year) });
      onSaved(saved.scorecard);
      setMessage(`${year} added. Set a baseline and target on each KPI.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add the year.");
    }
  }

  async function removeYear(value: number) {
    const goalCount = doc.goals.filter((goal) => goal.year === value).length;
    if (!window.confirm(`Remove ${value}? This deletes its monthly actuals and ${goalCount} department goal${goalCount === 1 ? "" : "s"}.`)) return;
    setError(null);
    try {
      const saved = await mutate(`/api/years/${value}`, "DELETE");
      onSaved(saved.scorecard);
      setMessage(`${value} removed.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove the year.");
    }
  }

  async function saveMeta() {
    setError(null);
    setMessage(null);
    try {
      const saved = await mutate("/api/meta", "PUT", { ...doc.meta, title, lede, asOf });
      onSaved(saved.scorecard);
      setMessage("Portfolio text saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save portfolio text.");
    }
  }

  function exportJson() {
    const blob = new Blob([`${JSON.stringify(doc, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "qa-kpi-command-center.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importJson() {
    setError(null);
    setMessage(null);
    try {
      const parsed: unknown = JSON.parse(importText);
      const saved = await mutate("/api/import", "POST", parsed);
      onSaved(saved.scorecard);
      setMessage("Import replaced the scorecard.");
      setImportText("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import failed.");
    }
  }

  async function resetSeed() {
    if (!window.confirm("Replace all KPIs and goals with config/kpis.json from this deployment?")) return;
    setError(null);
    try {
      const saved = await mutate("/api/reset-seed", "POST");
      onSaved(saved.scorecard);
      setMessage("Restored the seed file.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Reset failed.");
    }
  }

  return (
    <div className="editor">
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {message ? <p className="form-ok" role="status">{message}</p> : null}
      <h3>Reporting years</h3>
      <ul className="edit-list">
        {doc.meta.years.map((item) => (
          <li key={item} className="year-row">
            <span>{item}</span>
            <button type="button" className="button danger" disabled={!canWrite} onClick={() => void removeYear(item)}>Remove {item}</button>
          </li>
        ))}
      </ul>
      <div className="form-row">
        <label className="field"><span>New year</span><input inputMode="numeric" value={year} onChange={(event) => setYear(event.target.value)} disabled={!canWrite} /></label>
        <button type="button" className="button primary" disabled={!canWrite} onClick={() => void addYear()}>Add year</button>
      </div>
      <h3>Portfolio text</h3>
      <label className="field"><span>Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} disabled={!canWrite} /></label>
      <label className="field"><span>As of</span><input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} disabled={!canWrite} /></label>
      <label className="field"><span>Introduction</span><textarea rows={3} value={lede} onChange={(event) => setLede(event.target.value)} disabled={!canWrite} /></label>
      <button type="button" className="button" disabled={!canWrite} onClick={() => void saveMeta()}>Save portfolio text</button>
      <h3>Import and export</h3>
      <div className="form-actions">
        <button type="button" className="button" onClick={exportJson}>Export JSON</button>
        <button type="button" className="button danger" disabled={!canWrite} onClick={() => void resetSeed()}>Restore seed file</button>
      </div>
      <label className="field">
        <span>Import JSON</span>
        <textarea rows={8} value={importText} onChange={(event) => setImportText(event.target.value)} disabled={!canWrite} placeholder="Paste a scorecard export here." />
      </label>
      <label className="field">
        <span>Or choose a file</span>
        <input
          type="file"
          accept="application/json,.json"
          disabled={!canWrite}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            void file.text().then(setImportText);
          }}
        />
      </label>
      <button type="button" className="button primary" disabled={!canWrite || !importText.trim()} onClick={() => void importJson()}>
        Import and replace
      </button>
    </div>
  );
}

function numberInput(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

function monthInputs(series: Series | undefined): string[] {
  const actuals = series?.actuals ?? Array.from({ length: 12 }, () => null);
  return Array.from({ length: 12 }, (_, index) => numberInput(actuals[index]));
}

function readSeries(baseline: string, target: string, actuals: string[]): { baseline: number | null; target: number | null; actuals: (number | null)[] } | string {
  const base = parseLoose(baseline, "Baseline");
  const tgt = parseLoose(target, "Target");
  if (typeof base === "string") return base;
  if (typeof tgt === "string") return tgt;
  const months: (number | null)[] = [];
  for (let index = 0; index < 12; index += 1) {
    const parsed = parseLoose(actuals[index] ?? "", MONTHS[index] ?? `Month ${index + 1}`);
    if (typeof parsed === "string") return parsed;
    months.push(parsed);
  }
  return { baseline: base, target: tgt, actuals: months };
}

function parseLoose(raw: string, label: string): number | null | string {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return `${label} must be a number or blank.`;
  return value;
}
