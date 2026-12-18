import { useEffect, useState } from "react";
import { formatDate } from "../shared/format.ts";
import { defaultYear } from "../shared/select.ts";
import type { Quarter, Scorecard } from "../shared/types.ts";
import { parseScorecard } from "../shared/validate.ts";
import { loadInitial, type Session } from "./api.ts";
import { AdminPage } from "./AdminPage.tsx";
import { GoalsPage } from "./GoalsPage.tsx";
import { buildHash, parseHash, type RouteState } from "./router.ts";
import { ScorecardPage } from "./Scorecard.tsx";

export function App() {
  const [route, setRoute] = useState<RouteState>(() => parseHash(window.location.hash));
  const [doc, setDoc] = useState<Scorecard | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setMode] = useState<"api" | "static">("static");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadInitial()
      .then((loaded) => {
        if (cancelled) return;
        const parsed = parseScorecard(loaded.doc);
        if (!parsed.ok) {
          setError(parsed.errors.join(" "));
          return;
        }
        setDoc(parsed.value);
        setSession(loaded.session);
        setMode(loaded.mode);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "The scorecard could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function onHash() {
      setRoute(parseHash(window.location.hash));
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!doc) return;
    const year = route.year !== null && doc.meta.years.includes(route.year) ? route.year : defaultYear(doc);
    if (route.year === year && window.location.hash) return;
    const next = buildHash({ ...route, year });
    if (window.location.hash !== next) {
      history.replaceState(null, "", next);
      setRoute(parseHash(next));
    }
  }, [doc, route]);

  function go(partial: Partial<RouteState>) {
    const next = { ...route, ...partial };
    const hash = buildHash(next);
    if (window.location.hash === hash) setRoute(next);
    else window.location.hash = hash;
  }

  const year = doc && route.year !== null && doc.meta.years.includes(route.year) ? route.year : doc ? defaultYear(doc) : 2026;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="page">
        <header className="top">
          <div>
            <p className="eyebrow">{doc ? `${doc.meta.owner} · ${doc.meta.role}` : "Raul Barrios · Quality engineering"}</p>
            <h1>{doc?.meta.title ?? "QA KPI Command Center"}</h1>
            <p className="lede">{doc?.meta.lede ?? "Loading the scorecard."}</p>
            <p className="companion">
              {doc ? (
                <a href={doc.meta.companionUrl}>Companion to {doc.meta.companionLabel}</a>
              ) : null}
              {doc ? <span> · As of {formatDate(doc.meta.asOf)}</span> : null}
              {mode === "static" ? <span> · Static demo</span> : null}
            </p>
          </div>
        </header>
        <nav className="nav" aria-label="Sections">
          <a href={buildHash({ ...route, route: "scorecard", kpi: null })} aria-current={route.route === "scorecard" ? "page" : undefined}>Scorecard</a>
          <a href={buildHash({ ...route, route: "goals", kpi: null })} aria-current={route.route === "goals" ? "page" : undefined}>Department goals</a>
          <a href={buildHash({ ...route, route: "admin", kpi: null })} aria-current={route.route === "admin" ? "page" : undefined}>Admin</a>
        </nav>
        <main id="main" tabIndex={-1}>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {!doc || !session ? <p className="loading">Loading the scorecard…</p> : null}
          {doc && session && route.route === "scorecard" ? (
            <ScorecardPage
              doc={doc}
              year={year}
              quarter={route.quarter}
              category={route.category}
              kpiId={route.kpi}
              onYear={(value) => go({ year: value })}
              onQuarter={(value: Quarter) => go({ quarter: value })}
              onCategory={(value) => go({ category: value })}
              onKpi={(id) => go({ kpi: id })}
            />
          ) : null}
          {doc && session && route.route === "goals" ? (
            <GoalsPage
              doc={doc}
              year={year}
              category={route.goalCategory}
              status={route.goalStatus}
              onYear={(value) => go({ year: value })}
              onCategory={(value) => go({ goalCategory: value })}
              onStatus={(value) => go({ goalStatus: value })}
            />
          ) : null}
          {doc && session && route.route === "admin" ? (
            <AdminPage
              doc={doc}
              session={session}
              mode={mode}
              year={year}
              tab={route.admin}
              onTab={(admin) => go({ admin })}
              onYear={(value) => go({ year: value })}
              onSaved={setDoc}
            />
          ) : null}
        </main>
        <footer className="footer">Built by Raul Barrios · QA Leadership · Mock data</footer>
      </div>
    </>
  );
}
