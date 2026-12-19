import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import pg from "pg";
import type { AccessRecord, Scorecard } from "../shared/types.ts";
import { emptyAccess, parseScorecard } from "../shared/validate.ts";

const { Pool } = pg;

export interface StoreTx {
  getDocument(): Scorecard;
  putDocument(doc: Scorecard): void;
  getAccess(): AccessRecord;
  claim(owner: { sub: string; userId: number; label: string }): void;
}

export interface Store {
  persistence: "memory" | "file" | "postgres";
  transaction<T>(fn: (tx: StoreTx) => Promise<T> | T): Promise<T>;
}

interface State {
  scorecard: Scorecard;
  access: AccessRecord;
}

function cloneState(state: State): State {
  return structuredClone(state);
}

export function createMemoryStore(seed: Scorecard): Store {
  let state: State = { scorecard: structuredClone(seed), access: emptyAccess() };
  let chain: Promise<unknown> = Promise.resolve();
  return {
    persistence: "memory",
    transaction(fn) {
      const run = chain.then(async () => {
        const draft = cloneState(state);
        let scorecard = draft.scorecard;
        let access = draft.access;
        const tx: StoreTx = {
          getDocument: () => scorecard,
          putDocument: (doc) => {
            scorecard = doc;
          },
          getAccess: () => access,
          claim: (owner) => {
            access = { ownerSub: owner.sub, ownerUserId: owner.userId, ownerLabel: owner.label };
          },
        };
        const result = await fn(tx);
        state = { scorecard, access };
        return result;
      });
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

export function createFileStore(filePath: string, seed: Scorecard): Store {
  let state: State = { scorecard: structuredClone(seed), access: emptyAccess() };
  let ready: Promise<void> | undefined;
  let chain: Promise<unknown> = Promise.resolve();

  async function load(): Promise<void> {
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") throw new Error("Scorecard file is not an object.");
      const body = parsed as { scorecard?: unknown; access?: unknown };
      const scorecard = parseScorecard(body.scorecard);
      if (!scorecard.ok) {
        throw new Error(`Scorecard file is invalid: ${scorecard.errors.join(" ")}`);
      }
      const access = isAccess(body.access) ? body.access : emptyAccess();
      state = { scorecard: scorecard.value, access };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      state = { scorecard: structuredClone(seed), access: emptyAccess() };
      await persist();
    }
  }

  async function persist(): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`);
    await rename(tmp, filePath);
  }

  function ensure(): Promise<void> {
    if (!ready) {
      ready = load().catch((error: unknown) => {
        ready = undefined;
        throw error;
      });
    }
    return ready;
  }

  return {
    persistence: "file",
    transaction(fn) {
      const run = chain.then(async () => {
        await ensure();
        const draft = cloneState(state);
        let scorecard = draft.scorecard;
        let access = draft.access;
        const tx: StoreTx = {
          getDocument: () => scorecard,
          putDocument: (doc) => {
            scorecard = doc;
          },
          getAccess: () => access,
          claim: (owner) => {
            access = { ownerSub: owner.sub, ownerUserId: owner.userId, ownerLabel: owner.label };
          },
        };
        const result = await fn(tx);
        state = { scorecard, access };
        await persist();
        return result;
      });
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

function isAccess(value: unknown): value is AccessRecord {
  if (!value || typeof value !== "object") return false;
  const access = value as AccessRecord;
  return (
    (access.ownerSub === null || typeof access.ownerSub === "string") &&
    (access.ownerUserId === null || typeof access.ownerUserId === "number") &&
    (access.ownerLabel === null || typeof access.ownerLabel === "string")
  );
}

export async function createPostgresStore(databaseUrl: string, seed: Scorecard): Promise<Store> {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 4,
    ssl: sslOption(databaseUrl),
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const applied = await pool.query<{ id: string }>("SELECT id FROM schema_migrations");
  const seen = new Set(applied.rows.map((row) => row.id));
  if (!seen.has("001_init")) {
    // One statement per call. A pooled Postgres rejects several commands in one prepared query.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS scorecard_document (
        id integer PRIMARY KEY CHECK (id = 1),
        document jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_access (
        id integer PRIMARY KEY CHECK (id = 1),
        owner_sub text,
        owner_user_id bigint,
        owner_label text,
        claimed_at timestamptz
      )
    `);
    await pool.query("INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING", ["001_init"]);
  }
  const existing = await pool.query<{ document: Scorecard }>("SELECT document FROM scorecard_document WHERE id = 1");
  if (existing.rowCount === 0) {
    const seeded = parseScorecard(seed);
    if (!seeded.ok) throw new Error(`Seed scorecard is invalid: ${seeded.errors.join(" ")}`);
    await pool.query("INSERT INTO scorecard_document (id, document) VALUES (1, $1::jsonb)", [
      JSON.stringify(seeded.value),
    ]);
    await pool.query(
      "INSERT INTO app_access (id, owner_sub, owner_user_id, owner_label) VALUES (1, NULL, NULL, NULL) ON CONFLICT DO NOTHING",
    );
  }

  return {
    persistence: "postgres",
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const docResult = await client.query<{ document: Scorecard }>(
          "SELECT document FROM scorecard_document WHERE id = 1 FOR UPDATE",
        );
        const accessResult = await client.query<{
          owner_sub: string | null;
          owner_user_id: string | null;
          owner_label: string | null;
        }>("SELECT owner_sub, owner_user_id, owner_label FROM app_access WHERE id = 1 FOR UPDATE");
        const parsed = parseScorecard(docResult.rows[0]?.document);
        if (!parsed.ok) throw new Error(`Stored scorecard is invalid: ${parsed.errors.join(" ")}`);
        let scorecard = parsed.value;
        const accessRow = accessResult.rows[0];
        let access: AccessRecord = {
          ownerSub: accessRow?.owner_sub ?? null,
          ownerUserId: accessRow?.owner_user_id === null || accessRow?.owner_user_id === undefined
            ? null
            : Number(accessRow.owner_user_id),
          ownerLabel: accessRow?.owner_label ?? null,
        };
        const tx: StoreTx = {
          getDocument: () => scorecard,
          putDocument: (doc) => {
            scorecard = doc;
          },
          getAccess: () => access,
          claim: (owner) => {
            access = { ownerSub: owner.sub, ownerUserId: owner.userId, ownerLabel: owner.label };
          },
        };
        const result = await fn(tx);
        await client.query(
          "UPDATE scorecard_document SET document = $1::jsonb, updated_at = now() WHERE id = 1",
          [JSON.stringify(scorecard)],
        );
        await client.query(
          `INSERT INTO app_access (id, owner_sub, owner_user_id, owner_label, claimed_at)
           VALUES (1, $1, $2, $3, CASE WHEN $1::text IS NULL THEN NULL ELSE now() END)
           ON CONFLICT (id) DO UPDATE
           SET owner_sub = EXCLUDED.owner_sub,
               owner_user_id = EXCLUDED.owner_user_id,
               owner_label = EXCLUDED.owner_label,
               claimed_at = CASE
                 WHEN app_access.owner_sub IS NULL AND EXCLUDED.owner_sub IS NOT NULL THEN now()
                 ELSE app_access.claimed_at
               END`,
          [access.ownerSub, access.ownerUserId, access.ownerLabel],
        );
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

function sslOption(url: string): false | { rejectUnauthorized: boolean } | undefined {
  if (/localhost|127\.0\.0\.1/.test(url) || /sslmode=disable/.test(url)) return undefined;
  return { rejectUnauthorized: false };
}

export async function readSeed(seedPath: string): Promise<Scorecard> {
  const raw = await readFile(seedPath, "utf8");
  const parsed = parseScorecard(JSON.parse(raw) as unknown);
  if (!parsed.ok) {
    throw new Error(`config/kpis.json is invalid:\n${parsed.errors.join("\n")}`);
  }
  return parsed.value;
}
