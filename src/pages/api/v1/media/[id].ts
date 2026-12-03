import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { rateLimitFromEnv } from "../../../../lib/api/article-input";
import { ApiError, apiErrorResponse } from "../../../../lib/api/errors";
import { checkWriteRateLimit, jsonResponse } from "../../../../lib/api/http";
import { authenticateRequest, requireScope } from "../../../../lib/auth/keys";
import { deleteMedia } from "../../../../lib/media/service";

export const DELETE: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "delete");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing media id");
    const result = await deleteMedia(env.DB, env.MEDIA, id);
    return jsonResponse(result, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
