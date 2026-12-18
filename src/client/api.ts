import type { Scorecard } from "../shared/types.ts";

export interface Health {
  ok: true;
  service: string;
  persistence: "memory" | "file" | "postgres";
  authMode: "local" | "hosted";
}

export interface Session {
  canWrite: boolean;
  authMode: "local" | "hosted" | "static";
  viewer: string | null;
  persistence: string;
  ownerLabel?: string | null;
  writeBlock: string | null;
}

export interface Loaded {
  mode: "api" | "static";
  doc: unknown;
  health: Health | null;
  session: Session;
}

export interface MutationResult {
  ok: true;
  scorecard: Scorecard;
  id?: string;
}

const STATIC_SESSION: Session = {
  canWrite: false,
  authMode: "static",
  viewer: null,
  persistence: "none",
  writeBlock:
    "This copy is a read-only static demo. Edit it in the hosted Grok Build app, or change config/kpis.json and rebuild.",
};

export async function loadInitial(): Promise<Loaded> {
  try {
    const healthRes = await fetch("/api/health", { headers: { accept: "application/json" } });
    if (healthRes.ok) {
      const health = JSON.parse(await healthRes.text()) as Health;
      if (health && health.ok === true && health.service === "qa-kpi-command-center") {
        const [docRes, sessionRes] = await Promise.all([
          fetch("/api/scorecard", { headers: { accept: "application/json" } }),
          fetch("/api/session", { headers: { accept: "application/json" } }),
        ]);
        if (!docRes.ok || !sessionRes.ok) throw new Error("The scorecard API did not return data.");
        return {
          mode: "api",
          health,
          session: (await sessionRes.json()) as Session,
          doc: await docRes.json(),
        };
      }
    }
  } catch {
    // Fall through to the static seed. GitHub Pages has no API.
  }
  const configUrl = new URL("config/kpis.json", document.baseURI);
  const configRes = await fetch(configUrl);
  if (!configRes.ok) {
    throw new Error("Could not load the scorecard from the API or from config/kpis.json.");
  }
  return { mode: "static", health: null, session: STATIC_SESSION, doc: await configRes.json() };
}

export async function mutate(path: string, method: string, body?: unknown): Promise<MutationResult> {
  const response = await fetch(path, {
    method,
    headers: {
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json()) as MutationResult & { error?: string };
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
