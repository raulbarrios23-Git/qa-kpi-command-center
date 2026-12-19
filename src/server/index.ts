import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { authConfigFromEnv } from "./auth.ts";
import { startServer } from "./http.ts";
import { createFileStore, createPostgresStore, readSeed } from "./store.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.env.PORT || 8787);
const seedPath = process.env.SEED_PATH || resolve(root, "config/kpis.json");
const dataDir = process.env.DATA_DIR || resolve(root, "data");
const docsDir = process.env.DOCS_DIR || resolve(root, "docs");

const seed = await readSeed(seedPath);
const databaseUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim();
const published = Boolean(process.env.CURSOR_APP_ID?.trim() || process.env.VERCEL?.trim());
if (published && !databaseUrl) {
  throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
}
const store = databaseUrl
  ? await createPostgresStore(databaseUrl, seed)
  : createFileStore(resolve(dataDir, "scorecard.json"), seed);

const server = await startServer({
  store,
  seed,
  auth: authConfigFromEnv(),
  docsDir,
  port,
});
const address = server.address();
const shown = typeof address === "object" && address ? address.port : port;
console.log(`QA KPI Command Center listening on ${shown} (${store.persistence})`);
