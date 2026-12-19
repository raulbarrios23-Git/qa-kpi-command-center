import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { authConfigFromEnv, resolveViewer, sessionFor, writeDecision, type AuthConfig, type Viewer } from "./auth.ts";
import {
  addGoal,
  addKpi,
  addYear,
  deleteGoal,
  deleteKpi,
  deleteYear,
  MutationError,
  replaceScorecard,
  setSeries,
  updateGoal,
  updateKpi,
  updateMeta,
} from "./mutate.ts";
import type { Store } from "./store.ts";
import type { Scorecard } from "../shared/types.ts";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export interface AppOptions {
  store: Store;
  auth?: AuthConfig;
  docsDir?: string;
  seed: Scorecard;
}

const JSON_LIMIT = 1_000_000;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > JSON_LIMIT) throw new HttpError(413, "Request body is too large.");
    chunks.push(buffer);
  }
  if (size === 0) throw new HttpError(400, "Request body is empty.");
  const type = req.headers["content-type"] ?? "";
  if (!type.includes("application/json")) throw new HttpError(415, "Content-Type must be application/json.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new HttpError(400, "Request body is not valid JSON.");
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  res.end(payload);
}

function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof HttpError || error instanceof MutationError) {
    send(res, error.status, { error: error.message });
    return;
  }
  console.error(error);
  send(res, 500, { error: "The scorecard service hit an unexpected error." });
}

async function mutate(
  req: IncomingMessage,
  store: Store,
  auth: AuthConfig,
  change: (doc: Scorecard, body: unknown) => Scorecard | { scorecard: Scorecard; id: string } | Promise<Scorecard | { scorecard: Scorecard; id: string }>,
  body: unknown,
): Promise<{ scorecard: Scorecard; id?: string }> {
  const viewer = await resolveViewer(req, auth);
  return store.transaction(async (tx) => {
    const decision = writeDecision(viewer, tx.getAccess());
    if (!decision.allow) throw new HttpError(decision.status, decision.error);
    const result = await change(tx.getDocument(), body);
    const scorecard = "scorecard" in result ? result.scorecard : result;
    const id = "id" in result ? result.id : undefined;
    tx.putDocument(scorecard);
    if (decision.claim && viewer.kind === "person") claimViewer(tx, viewer);
    return { scorecard, id };
  });
}

function claimViewer(tx: { claim: (owner: { sub: string; userId: number; label: string }) => void }, viewer: Viewer): void {
  if (viewer.kind !== "person") return;
  tx.claim({ sub: viewer.sub, userId: viewer.userId, label: viewer.name || viewer.email || viewer.sub });
}

function contentType(filePath: string): string {
  switch (extname(filePath)) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".woff2":
      return "font/woff2";
    default:
      return "application/octet-stream";
  }
}

async function serveStatic(res: ServerResponse, docsDir: string | undefined, pathname: string): Promise<void> {
  if (!docsDir) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end("<!doctype html><title>QA KPI Command Center</title><p>API is running. Run npm run build to serve the dashboard.</p>");
    return;
  }
  const root = resolve(docsDir);
  const rawPath = pathname === "/" ? "/index.html" : pathname;
  const decoded = decodeURIComponent(rawPath);
  const full = resolve(root, `.${normalize(decoded)}`);
  if (full !== root && !full.startsWith(`${root}${sep}`)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  try {
    const file = await readFile(full);
    const cache = full.endsWith(".html") ? "no-cache" : "public, max-age=3600";
    res.writeHead(200, {
      "content-type": contentType(full),
      "cache-control": cache,
      "x-content-type-options": "nosniff",
    });
    res.end(file);
  } catch {
    try {
      const index = await readFile(join(root, "index.html"));
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
        "x-content-type-options": "nosniff",
      });
      res.end(index);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
    }
  }
}

export function createHandler(options: AppOptions) {
  const auth = options.auth ?? authConfigFromEnv();
  const { store, seed } = options;

  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const method = req.method || "GET";

      if (path === "/api/health" && method === "GET") {
        send(res, 200, {
          ok: true,
          service: "qa-kpi-command-center",
          persistence: store.persistence,
          authMode: auth.mode,
        });
        return;
      }

      if (path === "/api/session" && method === "GET") {
        const viewer = await resolveViewer(req, auth);
        const access = await store.transaction(async (tx) => tx.getAccess());
        send(res, 200, sessionFor(viewer, access, store.persistence));
        return;
      }

      if (path === "/api/scorecard" && method === "GET") {
        const scorecard = await store.transaction(async (tx) => tx.getDocument());
        send(res, 200, scorecard);
        return;
      }

      if (path === "/api/export" && method === "GET") {
        const scorecard = await store.transaction(async (tx) => tx.getDocument());
        send(res, 200, scorecard, {
          "content-disposition": "attachment; filename=\"qa-kpi-command-center.json\"",
        });
        return;
      }

      if ((path === "/api/scorecard" || path === "/api/import") && method === "PUT" || (path === "/api/import" && method === "POST")) {
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => replaceScorecard(doc, body), body);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      if (path === "/api/reset-seed" && method === "POST") {
        const saved = await mutate(req, store, auth, () => structuredClone(seed), undefined);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      if (path === "/api/meta" && method === "PUT") {
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => updateMeta(doc, body), body);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      if (path === "/api/kpis" && method === "POST") {
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => addKpi(doc, body), body);
        send(res, 201, { ok: true, id: saved.id, scorecard: saved.scorecard });
        return;
      }

      const kpiYear = /^\/api\/kpis\/([^/]+)\/years\/(\d{4})$/.exec(path);
      if (kpiYear && method === "PUT") {
        const id = decodeURIComponent(kpiYear[1] ?? "");
        const year = Number(kpiYear[2]);
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => setSeries(doc, id, year, body), body);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      const kpi = /^\/api\/kpis\/([^/]+)$/.exec(path);
      if (kpi && method === "PUT") {
        const id = decodeURIComponent(kpi[1] ?? "");
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => updateKpi(doc, id, body), body);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }
      if (kpi && method === "DELETE") {
        const id = decodeURIComponent(kpi[1] ?? "");
        const saved = await mutate(req, store, auth, (doc) => deleteKpi(doc, id), undefined);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      if (path === "/api/years" && method === "POST") {
        const body = await readJson(req);
        const year = body && typeof body === "object" && "year" in body ? Number((body as { year: unknown }).year) : Number.NaN;
        const saved = await mutate(req, store, auth, (doc) => addYear(doc, year), body);
        send(res, 201, { ok: true, scorecard: saved.scorecard });
        return;
      }

      const yearPath = /^\/api\/years\/(\d{4})$/.exec(path);
      if (yearPath && method === "DELETE") {
        const year = Number(yearPath[1]);
        const saved = await mutate(req, store, auth, (doc) => deleteYear(doc, year), undefined);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      if (path === "/api/goals" && method === "POST") {
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => addGoal(doc, body), body);
        send(res, 201, { ok: true, id: saved.id, scorecard: saved.scorecard });
        return;
      }

      const goal = /^\/api\/goals\/([^/]+)$/.exec(path);
      if (goal && method === "PUT") {
        const id = decodeURIComponent(goal[1] ?? "");
        const body = await readJson(req);
        const saved = await mutate(req, store, auth, (doc) => updateGoal(doc, id, body), body);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }
      if (goal && method === "DELETE") {
        const id = decodeURIComponent(goal[1] ?? "");
        const saved = await mutate(req, store, auth, (doc) => deleteGoal(doc, id), undefined);
        send(res, 200, { ok: true, scorecard: saved.scorecard });
        return;
      }

      if (path.startsWith("/api/")) {
        send(res, 404, { error: "No such API route." });
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        send(res, 405, { error: "Method not allowed." });
        return;
      }

      await serveStatic(res, options.docsDir, url.pathname);
    } catch (error) {
      sendError(res, error);
    }
  };
}

export function startServer(options: AppOptions & { port: number; host?: string }) {
  const handler = createHandler(options);
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  const host = options.host ?? "0.0.0.0";
  return new Promise<ReturnType<typeof createServer>>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => resolveListen(server));
  });
}

type HeaderSource = Headers | IncomingMessage["headers"];

export type HostRequest = {
  method?: string;
  url?: string;
  headers?: HeaderSource;
  arrayBuffer?: () => Promise<ArrayBuffer>;
};

/** The hosted function may receive a web Request or a Node request whose url is only a path. */
export function requestUrl(request: HostRequest): URL {
  const raw = request.url || "/";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed;
  } catch {
    // Node's IncomingMessage.url is a path, which URL cannot parse alone.
  }
  return new URL(raw, "http://localhost");
}

function copyHeaders(source: HeaderSource | undefined): IncomingMessage["headers"] {
  const headers: IncomingMessage["headers"] = {};
  if (!source) return headers;
  if (typeof (source as Headers).forEach === "function" && typeof (source as Headers).get === "function") {
    (source as Headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return headers;
  }
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) headers[key.toLowerCase()] = value;
  }
  return headers;
}

async function readBody(request: HostRequest, method: string): Promise<Buffer> {
  if (method === "GET" || method === "HEAD") return Buffer.alloc(0);
  if (typeof request.arrayBuffer === "function") return Buffer.from(await request.arrayBuffer());
  const stream = request as HostRequest & AsyncIterable<Buffer | Uint8Array | string>;
  if (typeof stream[Symbol.asyncIterator] !== "function") return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length ? Buffer.concat(chunks) : Buffer.alloc(0);
}

/** Published hosts invoke web Request handlers, not the local Node server. */
export async function handleWebRequest(
  request: HostRequest,
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
): Promise<Response> {
  const url = requestUrl(request);
  const method = request.method || "GET";
  const body = await readBody(request, method);
  const req = Readable.from(body.length ? [body] : []) as unknown as IncomingMessage;
  req.method = method;
  req.url = `${url.pathname}${url.search}`;
  req.headers = copyHeaders(request.headers);

  let status = 200;
  const responseHeaders: Record<string, string> = {};
  let settled = false;
  let settle: (response: Response) => void = () => undefined;
  const done = new Promise<Response>((resolveDone) => {
    settle = resolveDone;
  });
  function finish(response: Response) {
    if (settled) return;
    settled = true;
    settle(response);
  }
  const res = {
    writeHead(code: number, hdrs?: Record<string, string | number | readonly string[]>) {
      status = code;
      if (hdrs) {
        for (const [key, value] of Object.entries(hdrs)) {
          responseHeaders[key] = Array.isArray(value) ? value.join(", ") : String(value);
        }
      }
      return res;
    },
    end(payload?: unknown) {
      const bodyOut =
        payload === undefined || payload === null
          ? null
          : typeof payload === "string"
            ? payload
            : Buffer.isBuffer(payload)
              ? new Uint8Array(payload)
              : String(payload);
      finish(new Response(bodyOut, { status, headers: responseHeaders }));
      return res;
    },
  } as unknown as ServerResponse;

  try {
    await handler(req, res);
  } catch (error) {
    console.error(error);
    finish(
      new Response(JSON.stringify({ error: "The scorecard service hit an unexpected error." }), {
        status: 500,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      }),
    );
  }
  if (!settled) {
    finish(
      new Response(JSON.stringify({ error: "The scorecard service did not respond." }), {
        status: 500,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      }),
    );
  }
  return done;
}
