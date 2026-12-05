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
  serializeMedia,
} from "../../../../../lib/api/http";
import { authenticateRequest, requireScope } from "../../../../../lib/auth/keys";
import { generateArticleCover } from "../../../../../lib/media/cover";
import type { CoverAiBinding } from "../../../../../lib/media/cover";
import { getSiteConfig } from "../../../../../lib/i18n";
import { resolveSiteConfig } from "../../../../../site.config";

export const POST: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "write");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing article id");
    const body = await parseOptionalJsonBody<{ prompt?: unknown; alt?: unknown; version?: unknown; mode?: unknown }>(request, 32_768);
    const expectedVersion = parseExpectedVersion(request, body.version);
    const site = getSiteConfig(env, new URL(request.url).origin);
    const userConfig = resolveSiteConfig(env);
    const { article, media, deduplicated, seoWarnings, attached } = await generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai: (env as { AI?: CoverAiBinding }).AI ?? null, site, userConfig },
      { articleId: id, prompt: body.prompt, alt: body.alt, mode: body.mode, ...(expectedVersion !== undefined ? { expectedVersion } : {}) },
    );
    if (!attached) {
      // Background mode leaves the article untouched: no hooks, no ETag.
      return jsonResponse({ media: serializeMedia(media), deduplicated, attached: false });
    }
    await onArticleMutated(env, site, { locale: article.locale, slug: article.slug, pingSearchEngines: false });
    return jsonResponse(
      { article: serializeArticle(article, site.url), media: serializeMedia(media), deduplicated, seo_warnings: seoWarnings, attached: true },
      { status: 200, headers: { ETag: articleEtag(article.version) } },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
};
