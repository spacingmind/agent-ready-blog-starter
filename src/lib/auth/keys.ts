import { ApiError } from "../api/errors";
import type { ApiKeyRecord, ApiScope, AuthenticatedKey } from "../content/types";
import { ALL_SCOPES } from "../content/types";

export async function hashApiKey(rawKey: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawKey));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const ua = new Uint8Array(a.length / 2);
  const ub = new Uint8Array(b.length / 2);
  for (let i = 0; i < ua.length; i++) {
    ua[i] = parseInt(a.slice(i * 2, i * 2 + 2), 16) || 0;
    ub[i] = parseInt(b.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= (ua[i] ?? 0) ^ (ub[i] ?? 0);
  return diff === 0;
}

function genId(): string {
  return crypto.randomUUID();
}

export async function authenticateRequest(
  db: D1Database,
  env: { PUBLISH_API_KEY?: string },
  request: Request,
): Promise<AuthenticatedKey> {
  const auth = request.headers.get("authorization") ?? "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  const token = m && m[1] ? m[1].trim() : "";
  if (!token) throw new ApiError(401, "unauthorized", "Missing or malformed Authorization header");

  const tokenHash = await hashApiKey(token);

  if (env.PUBLISH_API_KEY && env.PUBLISH_API_KEY.length > 0) {
    const bootHash = await hashApiKey(env.PUBLISH_API_KEY);
    if (timingSafeEqualHex(bootHash, tokenHash)) {
      return { id: "bootstrap", name: "bootstrap", scopes: [...ALL_SCOPES], isBootstrap: true };
    }
  }

  const row = await db
    .prepare("SELECT id, name, key_hash, scopes, revoked_at FROM api_keys WHERE key_hash = ?1 AND revoked_at IS NULL")
    .bind(tokenHash)
    .first<{ id: string; name: string; key_hash: string; scopes: string; revoked_at: string | null }>();

  if (!row || !timingSafeEqualHex(row.key_hash, tokenHash)) {
    throw new ApiError(401, "unauthorized", "Invalid or revoked API key");
  }
  let scopes: ApiScope[] = [];
  try {
    scopes = JSON.parse(row.scopes) as ApiScope[];
  } catch {
    throw new ApiError(401, "unauthorized", "Invalid key scopes");
  }
  // best-effort last_used_at
  try {
    await db.prepare("UPDATE api_keys SET last_used_at = ?1 WHERE id = ?2").bind(new Date().toISOString(), row.id).run();
  } catch {}
  return { id: row.id, name: row.name, scopes, isBootstrap: false };
}

export function requireScope(key: AuthenticatedKey, scope: ApiScope): void {
  if (!key.scopes.includes(scope)) throw new ApiError(403, "insufficient_scope", `Missing scope: ${scope}`);
}

export async function createApiKey(
  db: D1Database,
  input: { name: string; scopes: ApiScope[] },
): Promise<{ record: ApiKeyRecord; rawKey: string }> {
  const name = (input?.name ?? "").trim();
  if (!name || name.length > 100) throw new ApiError(422, "validation_failed", "name must be 1-100 chars");
  const scopes = Array.isArray(input?.scopes) ? [...new Set(input.scopes)] : [];
  if (scopes.length === 0 || scopes.some((s) => !ALL_SCOPES.includes(s))) {
    throw new ApiError(422, "validation_failed", "scopes must be non-empty subset of ALL_SCOPES");
  }
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const rawKey = `blog_${b64}`;
  const keyPrefix = rawKey.slice(0, 12);
  const keyHash = await hashApiKey(rawKey);
  const id = genId();
  const now = new Date().toISOString();
  await db
    .prepare("INSERT INTO api_keys (id, name, key_prefix, key_hash, scopes, created_at) VALUES (?1,?2,?3,?4,?5,?6)")
    .bind(id, name, keyPrefix, keyHash, JSON.stringify(scopes), now)
    .run();
  const record: ApiKeyRecord = {
    id,
    name,
    keyPrefix,
    scopes: scopes as ApiScope[],
    createdAt: now,
    lastUsedAt: null,
    revokedAt: null,
  };
  return { record, rawKey };
}

export async function listApiKeys(db: D1Database): Promise<ApiKeyRecord[]> {
  const { results } = await db
    .prepare("SELECT id, name, key_prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys ORDER BY created_at DESC")
    .all<{ id: string; name: string; key_prefix: string; scopes: string; created_at: string; last_used_at: string | null; revoked_at: string | null }>();
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.key_prefix,
    scopes: JSON.parse(r.scopes) as ApiScope[],
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at,
  }));
}

export async function revokeApiKey(db: D1Database, id: string): Promise<ApiKeyRecord> {
  const row = await db
    .prepare("SELECT id, name, key_prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys WHERE id = ?1")
    .bind(id)
    .first<{ id: string; name: string; key_prefix: string; scopes: string; created_at: string; last_used_at: string | null; revoked_at: string | null }>();
  if (!row) throw new ApiError(404, "not_found", "API key not found");
  const now = new Date().toISOString();
  if (row.revoked_at === null) {
    await db.prepare("UPDATE api_keys SET revoked_at = ?1 WHERE id = ?2").bind(now, id).run();
    row.revoked_at = now;
  }
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes: JSON.parse(row.scopes) as ApiScope[],
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  };
}
