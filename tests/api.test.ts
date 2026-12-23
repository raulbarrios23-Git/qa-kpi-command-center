import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { AuthConfig } from "../src/server/auth.ts";
import { createHandler, handleWebRequest } from "../src/server/http.ts";
import { createFileStore, createMemoryStore, readSeed } from "../src/server/store.ts";
import { buildHash, parseHash } from "../src/client/router.ts";
import type { Scorecard } from "../src/shared/types.ts";

const seedPath = resolve(import.meta.dirname, "../config/kpis.json");
const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((done) => server.close(() => done()))));
});

async function listen(auth?: AuthConfig, file?: string) {
  const seed = await readSeed(seedPath);
  const store = file ? createFileStore(file, seed) : createMemoryStore(seed);
  const server = createServer(createHandler({ store, seed: structuredClone(seed), auth, docsDir: undefined }));
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${address.port}`, seed };
}

async function json(base: string, path: string, init?: RequestInit) {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const body = (await response.json()) as Record<string, unknown> & { scorecard?: Scorecard; error?: string; id?: string };
  return { response, body };
}

describe("scorecard API", () => {
  it("serves health, the seed, and a local write session", async () => {
    const { base } = await listen();
    const health = await json(base, "/api/health");
    expect(health.response.status).toBe(200);
    expect(health.body).toMatchObject({ ok: true, service: "qa-kpi-command-center", persistence: "memory", authMode: "local" });
    const session = await json(base, "/api/session");
    expect(session.body.canWrite).toBe(true);
    const scorecard = await json(base, "/api/scorecard");
    expect(scorecard.response.status).toBe(200);
    const doc = scorecard.body as unknown as Scorecard;
    expect(doc.kpis).toHaveLength(11);
    expect(doc.goals).toHaveLength(14);
  });

  it("adds, edits, and removes a KPI, including a zero actual and an empty month", async () => {
    const { base } = await listen();
    const created = await json(base, "/api/kpis", {
      method: "POST",
      body: JSON.stringify({
        name: "Escaped blockers",
        category: "Quality",
        owner: "Raul Barrios",
        unit: "count",
        direction: "lower",
        decimals: 0,
        description: "Count of blocker escapes.",
        notes: "",
        series: {
          "2026": { baseline: 4, target: 0, actuals: [2, 1, 0, null, null, null, null, null, null, null, null, null] },
        },
      }),
    });
    expect(created.response.status).toBe(201);
    const id = created.body.id ?? "";
    const kpi = created.body.scorecard?.kpis.find((item) => item.id === id);
    expect(kpi?.series["2026"]?.actuals[2]).toBe(0);
    expect(kpi?.series["2026"]?.actuals[3]).toBeNull();
    expect(kpi?.series["2027"]?.actuals.every((value) => value === null)).toBe(true);

    const series = await json(base, `/api/kpis/${id}/years/2026`, {
      method: "PUT",
      body: JSON.stringify({ baseline: 4, target: 0, actuals: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }),
    });
    expect(series.response.status).toBe(200);
    expect(series.body.scorecard?.kpis.find((item) => item.id === id)?.series["2026"]?.actuals[11]).toBe(0);

    const invalid = await json(base, `/api/kpis/${id}/years/2026`, {
      method: "PUT",
      body: JSON.stringify({ baseline: 1, target: 1, actuals: [1] }),
    });
    expect(invalid.response.status).toBe(400);

    const removed = await json(base, `/api/kpis/${id}`, { method: "DELETE" });
    expect(removed.body.scorecard?.kpis.some((item) => item.id === id)).toBe(false);
  });

  it("unlinks a deleted KPI from department goals", async () => {
    const { base } = await listen();
    const removed = await json(base, "/api/kpis/escape-rate", { method: "DELETE" });
    expect(removed.response.status).toBe(200);
    const stillLinked = removed.body.scorecard?.goals.some((goal) => goal.kpiIds.includes("escape-rate"));
    expect(stillLinked).toBe(false);
  });

  it("creates, updates, and deletes a department goal", async () => {
    const { base } = await listen();
    const created = await json(base, "/api/goals", {
      method: "POST",
      body: JSON.stringify({
        year: 2027,
        title: "Coach new analysts",
        description: "A people goal with no KPI.",
        category: "People/Team",
        owner: "Raul Barrios",
        start: "2027-01-15",
        due: "2027-06-30",
        status: "on_track",
        progress: 15,
        kpiIds: [],
        keyResults: [{ id: "kr-coach", title: "Pairing rota published", progress: 15 }],
      }),
    });
    expect(created.response.status).toBe(201);
    const id = created.body.id ?? "";
    const updated = await json(base, `/api/goals/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        id,
        year: 2027,
        title: "Coach new analysts",
        description: "Updated.",
        category: "People/Team",
        owner: "Raul Barrios",
        start: "2027-01-15",
        due: "2027-06-30",
        status: "at_risk",
        progress: 40,
        kpiIds: ["uat-first-pass"],
        keyResults: [{ id: "kr-coach", title: "Pairing rota published", progress: 40 }],
      }),
    });
    expect(updated.body.scorecard?.goals.find((goal) => goal.id === id)?.progress).toBe(40);
    const dangling = await json(base, `/api/goals/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        id,
        year: 2027,
        title: "Coach new analysts",
        description: "",
        category: "People/Team",
        owner: "Raul Barrios",
        start: "2027-01-15",
        due: "2027-06-30",
        status: "on_track",
        progress: 10,
        kpiIds: ["missing-kpi"],
        keyResults: [],
      }),
    });
    expect(dangling.response.status).toBe(400);
    const removed = await json(base, `/api/goals/${id}`, { method: "DELETE" });
    expect(removed.body.scorecard?.goals.some((goal) => goal.id === id)).toBe(false);
  });

  it("adds and removes a year, exports, imports, and restores the seed", async () => {
    const { base, seed } = await listen();
    const added = await json(base, "/api/years", { method: "POST", body: JSON.stringify({ year: 2028 }) });
    expect(added.response.status).toBe(201);
    expect(added.body.scorecard?.meta.years).toContain(2028);
    expect(added.body.scorecard?.kpis.every((kpi) => kpi.series["2028"]?.actuals.length === 12)).toBe(true);
    const duplicate = await json(base, "/api/years", { method: "POST", body: JSON.stringify({ year: 2028 }) });
    expect(duplicate.response.status).toBe(409);

    const exported = await json(base, "/api/export");
    expect(exported.response.headers.get("content-disposition")).toContain("qa-kpi-command-center.json");
    const roundTrip = await json(base, "/api/import", { method: "POST", body: JSON.stringify(exported.body) });
    expect(roundTrip.body.scorecard?.meta.years).toContain(2028);

    const removed = await json(base, "/api/years/2028", { method: "DELETE" });
    expect(removed.body.scorecard?.meta.years).not.toContain(2028);
    const lastYearGuard = await json(base, "/api/years/2026", { method: "DELETE" });
    expect(lastYearGuard.response.status).toBe(200);
    const cannotRemoveFinal = await json(base, "/api/years/2027", { method: "DELETE" });
    expect(cannotRemoveFinal.response.status).toBe(400);

    const meta = await json(base, "/api/meta", {
      method: "PUT",
      body: JSON.stringify({ ...seed.meta, years: [2027], lede: "Updated lede for the portfolio." }),
    });
    expect(meta.body.scorecard?.meta.lede).toContain("Updated lede");

    const reset = await json(base, "/api/reset-seed", { method: "POST" });
    expect(reset.body.scorecard?.kpis).toHaveLength(11);
    expect(reset.body.scorecard?.meta.years).toEqual([2026, 2027]);
  });

  it("persists edits in the file store", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa-kpi-"));
    try {
      const file = join(dir, "scorecard.json");
      const first = await listen(undefined, file);
      await json(first.base, "/api/meta", {
        method: "PUT",
        body: JSON.stringify({ ...(await readSeed(seedPath)).meta, lede: "Persisted lede." }),
      });
      const second = await listen(undefined, file);
      const loaded = await json(second.base, "/api/scorecard");
      expect((loaded.body as unknown as Scorecard).meta.lede).toBe("Persisted lede.");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("published web handler", () => {
  it("serves the read API and rejects anonymous writes", async () => {
    const seed = await readSeed(seedPath);
    const store = createMemoryStore(seed);
    const handler = createHandler({
      store,
      seed: structuredClone(seed),
      auth: {
        mode: "hosted",
        appId: "app_test",
        issuer: "https://issuer.test",
        getKey: async () => undefined,
      },
    });
    const health = await handleWebRequest(new Request("https://qa-kpi.example/api/health"), handler);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, service: "qa-kpi-command-center" });

    const scorecard = await handleWebRequest(new Request("https://qa-kpi.example/api/scorecard"), handler);
    expect(scorecard.status).toBe(200);
    const doc = (await scorecard.json()) as Scorecard;
    expect(doc.meta.title).toBe("QA KPI Command Center");
    expect(doc.kpis.length).toBeGreaterThan(0);

    const denied = await handleWebRequest(
      new Request("https://qa-kpi.example/api/meta", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...seed.meta, lede: "Anonymous edit." }),
      }),
      handler,
    );
    expect(denied.status).toBe(401);

    const nodeLike = await handleWebRequest(
      {
        method: "GET",
        url: "/api/scorecard",
        headers: { accept: "application/json" },
      },
      handler,
    );
    expect(nodeLike.status).toBe(200);
    const nodeDoc = (await nodeLike.json()) as Scorecard;
    expect(nodeDoc.kpis.length).toBeGreaterThan(0);

    const nodeWrite = await handleWebRequest(
      {
        method: "PUT",
        url: "/api/scorecard",
        headers: { "content-type": "application/json" },
        arrayBuffer: async () => {
          const bytes = new TextEncoder().encode(JSON.stringify({ ...seed, meta: { ...seed.meta, lede: "Nope." } }));
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      },
      handler,
    );
    expect(nodeWrite.status).toBe(401);
  });
});

describe("hosted write protection", () => {
  it("requires the signed-in owner account and rejects any other Cursor sign-in", async () => {
    const { publicKey, privateKey } = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const auth: AuthConfig = {
      mode: "hosted",
      appId: "app_test",
      issuer: "https://issuer.test",
      getKey: async () => publicKey,
    };
    const { base } = await listen(auth);
    const anonymous = await json(base, "/api/kpis/escape-rate", { method: "DELETE" });
    expect(anonymous.response.status).toBe(401);

    const strangerToken = await sign(privateKey, claims("user:7", "Someone Else", "someone@example.com"));
    const strangerFirst = await json(base, "/api/meta", {
      method: "PUT",
      headers: { "x-cursor-identity-v2": strangerToken, "content-type": "application/json" },
      body: JSON.stringify({ ...(await readSeed(seedPath)).meta, lede: "Stranger edit." }),
    });
    expect(strangerFirst.response.status).toBe(403);

    const ownerToken = await sign(privateKey, claims("user:42", "Raul Barrios", "Raulbarrios23@gmail.com"));
    const owned = await json(base, "/api/meta", {
      method: "PUT",
      headers: { authorization: "nope", "x-cursor-identity-v2": ownerToken, "content-type": "application/json" },
      body: JSON.stringify({ ...(await readSeed(seedPath)).meta, lede: "Owner edit." }),
    });
    expect(owned.response.status).toBe(200);

    const denied = await json(base, "/api/reset-seed", {
      method: "POST",
      headers: { "x-cursor-identity-v2": strangerToken },
    });
    expect(denied.response.status).toBe(403);

    const forged = await sign(privateKey, { ...claims("user:42", "Raul Barrios"), aud: "other-app" });
    const badAudience = await json(base, "/api/reset-seed", {
      method: "POST",
      headers: { "x-cursor-identity-v2": forged },
    });
    expect(badAudience.response.status).toBe(401);

    const session = await json(base, "/api/session", { headers: { "x-cursor-identity-v2": ownerToken } });
    expect(session.body.canWrite).toBe(true);
    expect(session.body.viewer).toBe("Raul Barrios");
  });
});

describe("hash routes", () => {
  it("round-trips filters for the scorecard, goals, and admin", () => {
    const state = parseHash("#/goals?year=2027&goalCategory=Compliance&goalStatus=not_started");
    expect(state).toMatchObject({ route: "goals", year: 2027, goalCategory: "Compliance", goalStatus: "not_started" });
    expect(parseHash(buildHash(state))).toMatchObject(state);
    const scorecard = parseHash("#/scorecard?year=2026&quarter=Q3&category=Automation&kpi=flaky-rate");
    expect(parseHash(buildHash(scorecard))).toEqual(scorecard);
    expect(parseHash("#/admin?admin=data").admin).toBe("data");
    expect(parseHash("").route).toBe("scorecard");
  });
});

function claims(sub: string, name: string, email = "someone@example.com") {
  return {
    iss: "https://issuer.test",
    aud: "app_test",
    sub,
    exp: Math.floor(Date.now() / 1000) + 600,
    name,
    email,
    email_verified: true,
    kind: "person",
    app_visibility: "public",
  };
}

async function sign(key: CryptoKey, payload: Record<string, unknown>): Promise<string> {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${Buffer.from(signature).toString("base64url")}`;
}
