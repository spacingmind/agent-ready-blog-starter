import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { onArticleMutated } from "../../../../../lib/agent/hooks";
import { parseOptionalJsonBody, rateLimitFromEnv } from "../../../../../lib/api/article-input";
import { ApiError, apiErrorResponse } from "../../../../../lib/api/errors";
import {
  articleEtag,
  checkWriteRateLimit,
  jsonResponse,
  parseExpectedVersion,
  serializeArticle,
} from "../../../../../lib/api/http";
import { authenticateRequest, requireScope } from "../../../../../lib/auth/keys";
import { unpublishArticle } from "../../../../../lib/content/service";
import { getSiteConfig } from "../../../../../lib/i18n";

export const POST: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "publish");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing article id");
    const body = await parseOptionalJsonBody<{ version?: unknown }>(request);
    const expectedVersion = parseExpectedVersion(request, body.version);
    const site = getSiteConfig(env, new URL(request.url).origin);
    const article = await unpublishArticle(env.DB, id, {
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    });
    await onArticleMutated(env, site, { locale: article.locale, slug: article.slug, pingSearchEngines: false });
    return jsonResponse(serializeArticle(article, site.url), {
      status: 200,
      headers: { ETag: articleEtag(article.version) },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
