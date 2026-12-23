import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerResponse } from "node:http";
import { authConfigFromEnv } from "./auth.ts";
import { createHandler, handleWebRequest, type HostRequest } from "./http.ts";
import { createFileStore, createPostgresStore, readSeed } from "./store.ts";
import { parseScorecard } from "../shared/validate.ts";
import type { Scorecard } from "../shared/types.ts";

type Runtime = {
  handle: ReturnType<typeof createHandler>;
};

const cache = globalThis as unknown as { qaKpiRuntime?: Promise<Runtime> };

function publishedHost(): boolean {
  return Boolean(process.env.CURSOR_APP_ID?.trim() || process.env.VERCEL?.trim());
}

function databaseUrlFromEnv(): string {
  // A transaction pooler drops the session between statements, which breaks the scorecard lock.
  return process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim() || "";
}

function projectRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const folder = basename(here);
  // Source module is src/server. The hosted bundle is api/[...path].js.
  if (folder === "server") return resolve(here, "../..");
  if (folder === "api") return resolve(here, "..");
  return process.cwd();
}

async function loadSeed(seedInput: unknown): Promise<Scorecard> {
  if (seedInput !== undefined) {
    const parsed = parseScorecard(seedInput);
    if (!parsed.ok) throw new Error(`Seed scorecard is invalid: ${parsed.errors.join(" ")}`);
    return parsed.value;
  }
  const root = projectRoot();
  const seedPath = process.env.SEED_PATH || resolve(root, "config/kpis.json");
  return readSeed(seedPath);
}

async function start(seedInput: unknown): Promise<Runtime> {
  const seed = await loadSeed(seedInput);
  const databaseUrl = databaseUrlFromEnv();
  if (publishedHost() && !databaseUrl) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  const store = databaseUrl
    ? await createPostgresStore(databaseUrl, seed)
    : createFileStore(resolve(process.env.DATA_DIR || resolve(projectRoot(), "data"), "scorecard.json"), seed);
  return {
    handle: createHandler({
      store,
      seed,
      auth: authConfigFromEnv(),
    }),
  };
}

export function getRuntime(seedInput?: unknown): Promise<Runtime> {
  cache.qaKpiRuntime ??= start(seedInput).catch((error: unknown) => {
    cache.qaKpiRuntime = undefined;
    throw error;
  });
  return cache.qaKpiRuntime;
}

function errorResponse(error: unknown): Response {
  console.error(error instanceof Error ? error.stack || error.message : error);
  return new Response(JSON.stringify({ error: "The scorecard service hit an unexpected error." }), {
    status: 500,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function handlePublishedRequest(request: HostRequest, nodeResponse?: ServerResponse, seedInput?: unknown): Promise<Response> {
  try {
    const runtime = await getRuntime(seedInput);
    const response = await handleWebRequest(request, runtime.handle);
    if (nodeResponse && typeof nodeResponse.writeHead === "function" && typeof nodeResponse.end === "function") {
      const payload = Buffer.from(await response.arrayBuffer());
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });
      nodeResponse.writeHead(response.status, headers);
      nodeResponse.end(payload);
    }
    return response;
  } catch (error) {
    const response = errorResponse(error);
    try {
      if (nodeResponse && typeof nodeResponse.writeHead === "function" && typeof nodeResponse.end === "function" && !nodeResponse.headersSent) {
        nodeResponse.writeHead(response.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        nodeResponse.end(JSON.stringify({ error: "The scorecard service hit an unexpected error." }));
      }
    } catch (writeError) {
      console.error(writeError instanceof Error ? writeError.message : writeError);
    }
    return response;
  }
}
