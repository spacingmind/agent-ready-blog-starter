import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { ApiError, apiErrorResponse } from "../../../../lib/api/errors";
import { checkWriteRateLimit, jsonResponse } from "../../../../lib/api/http";
import { authenticateRequest, requireScope, revokeApiKey } from "../../../../lib/auth/keys";

function rateLimitFromEnv(): number | undefined {
  if (!env.API_RATE_LIMIT_PER_MIN) return undefined;
  const n = Number.parseInt(env.API_RATE_LIMIT_PER_MIN, 10);
  return Number.isFinite(n) ? n : undefined;
}

export const DELETE: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "admin");
    checkWriteRateLimit(key.id, rateLimitFromEnv());
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing key id");
    const record = await revokeApiKey(env.DB, id);
    return jsonResponse({
      id: record.id,
      name: record.name,
      key_prefix: record.keyPrefix,
      scopes: record.scopes,
      created_at: record.createdAt,
      last_used_at: record.lastUsedAt,
      revoked_at: record.revokedAt,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
