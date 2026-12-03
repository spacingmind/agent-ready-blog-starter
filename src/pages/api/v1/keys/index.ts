import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { apiErrorResponse } from "../../../../lib/api/errors";
import { checkWriteRateLimit, jsonResponse, parseJsonBody } from "../../../../lib/api/http";
import { authenticateRequest, createApiKey, listApiKeys, requireScope } from "../../../../lib/auth/keys";
import type { ApiKeyRecord, ApiScope } from "../../../../lib/content/types";

function serializeKey(r: ApiKeyRecord) {
  return {
    id: r.id,
    name: r.name,
    key_prefix: r.keyPrefix,
    scopes: r.scopes,
    created_at: r.createdAt,
    last_used_at: r.lastUsedAt,
    revoked_at: r.revokedAt,
  };
}

function rateLimitFromEnv(): number | undefined {
  if (!env.API_RATE_LIMIT_PER_MIN) return undefined;
  const n = Number.parseInt(env.API_RATE_LIMIT_PER_MIN, 10);
  return Number.isFinite(n) ? n : undefined;
}

export const GET: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "admin");
    const keys = await listApiKeys(env.DB);
    return jsonResponse({ items: keys.map(serializeKey) });
  } catch (err) {
    return apiErrorResponse(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "admin");
    checkWriteRateLimit(key.id, rateLimitFromEnv());
    const body = await parseJsonBody<{ name?: unknown; scopes?: unknown }>(request, 32_768);
    const { record, rawKey } = await createApiKey(env.DB, {
      name: typeof body.name === "string" ? body.name : "",
      scopes: Array.isArray(body.scopes) ? (body.scopes as ApiScope[]) : [],
    });
    return jsonResponse({ ...serializeKey(record), key: rawKey }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
