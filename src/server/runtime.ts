import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import { authConfigFromEnv } from "./auth.ts";
import { createHandler, handleWebRequest } from "./http.ts";
import { createFileStore, createPostgresStore, readSeed } from "./store.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

type Runtime = {
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
};

const cache = globalThis as unknown as { qaKpiRuntime?: Promise<Runtime> };

function publishedHost(): boolean {
  return Boolean(process.env.CURSOR_APP_ID?.trim() || process.env.VERCEL?.trim());
}

async function start(): Promise<Runtime> {
  const seedPath = process.env.SEED_PATH || resolve(root, "config/kpis.json");
  const dataDir = process.env.DATA_DIR || resolve(root, "data");
  const seed = await readSeed(seedPath);
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (publishedHost() && !databaseUrl) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  const store = databaseUrl
    ? await createPostgresStore(databaseUrl, seed)
    : createFileStore(resolve(dataDir, "scorecard.json"), seed);
  return {
    handle: createHandler({
      store,
      seed,
      auth: authConfigFromEnv(),
    }),
  };
}

export function getRuntime(): Promise<Runtime> {
  cache.qaKpiRuntime ??= start().catch((error: unknown) => {
    cache.qaKpiRuntime = undefined;
    throw error;
  });
  return cache.qaKpiRuntime;
}

export async function handlePublishedRequest(request: Request): Promise<Response> {
  const runtime = await getRuntime();
  return handleWebRequest(request, runtime.handle);
}
