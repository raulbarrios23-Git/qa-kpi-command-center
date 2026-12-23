import type { IncomingMessage } from "node:http";

export type Viewer =
  | { kind: "local"; sub: string; name: string; userId: number }
  | { kind: "person"; sub: string; name: string; userId: number; email: string; emailVerified: boolean }
  | { kind: "key"; sub: string; name: string; ownerUserId: number | null }
  | { kind: "anonymous"; reason: string };

export interface AccessSnapshot {
  ownerSub: string | null;
  ownerUserId: number | null;
  ownerLabel: string | null;
}

export type AuthConfig =
  | { mode: "local" }
  | {
      mode: "hosted";
      appId: string;
      issuer: string;
      getKey: (kid: string | undefined) => Promise<CryptoKey | undefined>;
    };

const IDENTITY_HEADER = "x-cursor-identity-v2";
const PERSON_HEADER = "x-cursor-identity";
const CLOCK_TOLERANCE_SECONDS = 60;

const LOCAL_VIEWER: Viewer = {
  kind: "local",
  sub: "user:0",
  name: "Raul Barrios",
  userId: 0,
};

/** Only this signed-in Cursor account may edit the hosted scorecard. */
const EDITOR_EMAIL = "raulbarrios23@gmail.com";

function isEditor(viewer: Viewer): boolean {
  return (
    viewer.kind === "person" &&
    viewer.emailVerified &&
    viewer.email.trim().toLowerCase() === EDITOR_EMAIL
  );
}

export function headerValue(req: IncomingMessage, name: string): string {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw.join(", ");
  return typeof raw === "string" ? raw : "";
}

function decodeBase64Url(part: string): Uint8Array | undefined {
  if (!part || !/^[A-Za-z0-9_-]+$/.test(part)) return undefined;
  try {
    return new Uint8Array(Buffer.from(part, "base64url"));
  } catch {
    return undefined;
  }
}

function decodeJson(part: string): Record<string, unknown> | undefined {
  const bytes = decodeBase64Url(part);
  if (!bytes) return undefined;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export async function verifyIdentityToken(token: string, config: Extract<AuthConfig, { mode: "hosted" }>): Promise<Viewer> {
  const parts = token.split(".");
  if (parts.length !== 3) return { kind: "anonymous", reason: "malformed_token" };
  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) return { kind: "anonymous", reason: "malformed_token" };
  const header = decodeJson(headerPart);
  const claims = decodeJson(payloadPart);
  const signature = decodeBase64Url(signaturePart);
  if (!header || !claims || !signature || header.alg !== "RS256") {
    return { kind: "anonymous", reason: "malformed_token" };
  }
  if (header.kid !== undefined && typeof header.kid !== "string") {
    return { kind: "anonymous", reason: "malformed_token" };
  }
  let key: CryptoKey | undefined;
  try {
    key = await config.getKey(typeof header.kid === "string" ? header.kid : undefined);
  } catch {
    return { kind: "anonymous", reason: "issuer_unreachable" };
  }
  if (!key) return { kind: "anonymous", reason: "unknown_key" };
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    signature as BufferSource,
    signed,
  );
  if (!valid) return { kind: "anonymous", reason: "bad_signature" };
  const issuer = config.issuer.replace(/\/$/, "");
  if (claims.iss !== issuer) return { kind: "anonymous", reason: "wrong_issuer" };
  const audience = claims.aud;
  const audienceOk = audience === config.appId || (Array.isArray(audience) && audience.includes(config.appId));
  if (!audienceOk) return { kind: "anonymous", reason: "wrong_audience" };
  const exp = claims.exp;
  const nbf = claims.nbf;
  if (typeof exp !== "number" || (nbf !== undefined && typeof nbf !== "number")) {
    return { kind: "anonymous", reason: "invalid_claims" };
  }
  const now = Date.now() / 1000;
  if (exp + CLOCK_TOLERANCE_SECONDS < now) return { kind: "anonymous", reason: "expired" };
  if (typeof nbf === "number" && nbf - CLOCK_TOLERANCE_SECONDS > now) {
    return { kind: "anonymous", reason: "invalid_claims" };
  }
  return viewerFromClaims(claims);
}

function viewerFromClaims(claims: Record<string, unknown>): Viewer {
  const sub = claims.sub;
  const name = typeof claims.name === "string" ? claims.name : "";
  if (typeof sub !== "string" || !sub) return { kind: "anonymous", reason: "invalid_claims" };
  if (claims.kind === "key") {
    const ownerUserId = typeof claims.owner_user_id === "number" ? claims.owner_user_id : null;
    return { kind: "key", sub, name: name || "API key", ownerUserId };
  }
  const user = /^user:(\d+)$/.exec(sub);
  if (!user) return { kind: "anonymous", reason: "invalid_claims" };
  const visibility = claims.app_visibility;
  if (visibility !== undefined && visibility !== "private" && visibility !== "public" && visibility !== "team") {
    return { kind: "anonymous", reason: "invalid_claims" };
  }
  return {
    kind: "person",
    sub,
    name,
    userId: Number(user[1]),
    email: typeof claims.email === "string" ? claims.email : "",
    emailVerified: claims.email_verified === true,
  };
}

export async function resolveViewer(req: IncomingMessage, config: AuthConfig): Promise<Viewer> {
  if (config.mode === "local") return LOCAL_VIEWER;
  const token = headerValue(req, IDENTITY_HEADER) || headerValue(req, PERSON_HEADER);
  if (!token) return { kind: "anonymous", reason: "missing_header" };
  return verifyIdentityToken(token, config);
}

export function writeDecision(
  viewer: Viewer,
  access: AccessSnapshot,
): { allow: true; claim: boolean } | { allow: false; status: 401 | 403; error: string } {
  if (viewer.kind === "anonymous") {
    return {
      allow: false,
      status: 401,
      error: "Sign in with Grok Build to edit this scorecard. Anonymous visitors can read it.",
    };
  }
  if (viewer.kind === "local") return { allow: true, claim: false };
  if (viewer.kind === "person") {
    if (!isEditor(viewer)) {
      return {
        allow: false,
        status: 403,
        error: "Only the signed-in scorecard owner can save changes.",
      };
    }
    return { allow: true, claim: access.ownerSub !== viewer.sub };
  }
  if (
    access.ownerSub &&
    viewer.kind === "key" &&
    access.ownerUserId !== null &&
    viewer.ownerUserId !== null &&
    viewer.ownerUserId === access.ownerUserId
  ) {
    return { allow: true, claim: false };
  }
  return {
    allow: false,
    status: 403,
    error: "Only the signed-in scorecard owner can save changes.",
  };
}

export function sessionFor(viewer: Viewer, access: AccessSnapshot, persistence: string) {
  const decision = writeDecision(viewer, access);
  return {
    canWrite: decision.allow,
    authMode: viewer.kind === "local" ? "local" : "hosted",
    viewer: viewer.kind === "anonymous" ? null : viewer.name || viewer.sub,
    persistence,
    ownerLabel: access.ownerLabel,
    writeBlock: decision.allow ? null : decision.error,
  };
}

interface JsonWebKeySet {
  keys?: unknown[];
}

export function createJwksResolver(issuer: string): (kid: string | undefined) => Promise<CryptoKey | undefined> {
  let cached: { keys: Map<string, CryptoKey>; fetchedAt: number } | undefined;
  let pending: Promise<Map<string, CryptoKey>> | undefined;

  async function load(): Promise<Map<string, CryptoKey>> {
    if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) return cached.keys;
    if (!pending) {
      pending = fetchKeySet(issuer).finally(() => {
        pending = undefined;
      });
    }
    const keys = await pending;
    cached = { keys, fetchedAt: Date.now() };
    return keys;
  }

  return async (kid) => {
    const keys = await load();
    if (kid) return keys.get(kid);
    return keys.size === 1 ? keys.values().next().value : undefined;
  };
}

async function fetchKeySet(issuer: string): Promise<Map<string, CryptoKey>> {
  const response = await fetch(`${issuer.replace(/\/$/, "")}/keys`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Identity issuer returned ${response.status}.`);
  const body = (await response.json()) as JsonWebKeySet;
  if (!Array.isArray(body.keys)) throw new Error("Identity issuer JWKS has no keys.");
  const keys = new Map<string, CryptoKey>();
  for (const candidate of body.keys) {
    if (typeof candidate !== "object" || candidate === null) continue;
    const jwk = candidate as { kty?: unknown; kid?: unknown; n?: unknown; e?: unknown; alg?: unknown; use?: unknown };
    if (
      jwk.kty !== "RSA" ||
      typeof jwk.kid !== "string" ||
      typeof jwk.n !== "string" ||
      typeof jwk.e !== "string" ||
      (jwk.alg !== undefined && jwk.alg !== "RS256") ||
      (jwk.use !== undefined && jwk.use !== "sig")
    ) {
      continue;
    }
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      ),
    );
  }
  return keys;
}

export function authConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const appId = env.CURSOR_APP_ID?.trim() ?? "";
  const vercel = env.VERCEL?.trim() ?? "";
  if (!appId && !vercel) return { mode: "local" };
  const issuer = (env.CURSOR_APP_IDENTITY_ISSUER?.trim() || "https://api.cursor.com/apps/identity").replace(/\/$/, "");
  return {
    mode: "hosted",
    appId: appId || "unset",
    issuer,
    getKey: createJwksResolver(issuer),
  };
}
