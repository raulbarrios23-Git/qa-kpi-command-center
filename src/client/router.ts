import type { Quarter } from "../shared/types.ts";

export type RouteName = "scorecard" | "goals" | "admin";
export type AdminTab = "kpis" | "goals" | "data";

export interface RouteState {
  route: RouteName;
  year: number | null;
  quarter: Quarter;
  category: string;
  kpi: string | null;
  goalCategory: string;
  goalStatus: string;
  admin: AdminTab;
}

const QUARTERS = new Set(["all", "Q1", "Q2", "Q3", "Q4"]);

export function parseHash(hash: string): RouteState {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [pathPart = "/scorecard", queryPart = ""] = (raw || "/scorecard").split("?");
  const params = new URLSearchParams(queryPart);
  const route: RouteName = pathPart.includes("goals") ? "goals" : pathPart.includes("admin") ? "admin" : "scorecard";
  const quarterValue = params.get("quarter") ?? "all";
  const quarter = (QUARTERS.has(quarterValue) ? quarterValue : "all") as Quarter;
  const yearRaw = params.get("year");
  const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;
  const adminValue = params.get("admin");
  const admin: AdminTab = adminValue === "goals" || adminValue === "data" ? adminValue : "kpis";
  return {
    route,
    year,
    quarter,
    category: params.get("category") || "All",
    kpi: params.get("kpi"),
    goalCategory: params.get("goalCategory") || "All",
    goalStatus: params.get("goalStatus") || "All",
    admin,
  };
}

export function buildHash(state: RouteState): string {
  const params = new URLSearchParams();
  if (state.year !== null) params.set("year", String(state.year));
  if (state.route === "scorecard") {
    if (state.quarter !== "all") params.set("quarter", state.quarter);
    if (state.category !== "All") params.set("category", state.category);
    if (state.kpi) params.set("kpi", state.kpi);
  }
  if (state.route === "goals") {
    if (state.goalCategory !== "All") params.set("goalCategory", state.goalCategory);
    if (state.goalStatus !== "All") params.set("goalStatus", state.goalStatus);
  }
  if (state.route === "admin" && state.admin !== "kpis") params.set("admin", state.admin);
  const query = params.toString();
  return `#/${state.route}${query ? `?${query}` : ""}`;
}
