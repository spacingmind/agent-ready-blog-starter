import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { onArticleMutated } from "../../../../lib/agent/hooks";
import { mapCreateArticleBody, rateLimitFromEnv } from "../../../../lib/api/article-input";
import { ApiError, apiErrorResponse } from "../../../../lib/api/errors";
import { articleEtag, checkWriteRateLimit, jsonResponse, parseJsonBody, serializeArticle } from "../../../../lib/api/http";
import { authenticateRequest, requireScope } from "../../../../lib/auth/keys";
import { createArticle, listArticles } from "../../../../lib/content/service";
import type { ArticleStatus } from "../../../../lib/content/types";
import { getSiteConfig } from "../../../../lib/i18n";

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    const site = getSiteConfig(env, new URL(request.url).origin);
    const includeDrafts = key.scopes.includes("read_drafts");
    const statusParam = url.searchParams.get("status");
    let status: ArticleStatus | undefined;
    if (statusParam !== null) {
      if (statusParam !== "draft" && statusParam !== "published") {
        throw new ApiError(422, "validation_failed", "status must be 'draft' or 'published'");
      }
      if (statusParam === "draft" && !includeDrafts) {
        throw new ApiError(403, "insufficient_scope", "Missing scope: read_drafts");
      }
      status = statusParam;
    }
    const locale = url.searchParams.get("locale") ?? undefined;
    const tag = url.searchParams.get("tag") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const limitParam = url.searchParams.get("limit");
    const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
    if (limitParam && (!Number.isFinite(limit) || (limit ?? 0) < 1)) {
      throw new ApiError(422, "validation_failed", "limit must be a positive integer");
    }

    const result = await listArticles(env.DB, {
      includeDrafts,
      ...(locale ? { locale } : {}),
      ...(status ? { status } : {}),
      ...(tag ? { tag } : {}),
      ...(q ? { q } : {}),
      ...(cursor ? { cursor } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });

    return jsonResponse({
      items: result.items.map((a) => serializeArticle(a, site.url)),
      next_cursor: result.nextCursor,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "write");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const raw = await parseJsonBody<Record<string, unknown>>(request);
    const input = mapCreateArticleBody(raw);
    if (input.status === "published") {
      requireScope(key, "publish");
      if (!input.publishedAt) input.publishedAt = new Date().toISOString();
    }
    const site = getSiteConfig(env, new URL(request.url).origin);
    const { article, seoWarnings } = await createArticle(env.DB, input, {
      locales: site.locales,
      siteUrl: site.url,
    });
    if (article.status === "published") {
      await onArticleMutated(env, site, { locale: article.locale, slug: article.slug, pingSearchEngines: true });
    }
    return jsonResponse(
      { ...serializeArticle(article, site.url), seo_warnings: seoWarnings },
      { status: 201, headers: { ETag: articleEtag(article.version) } },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
};
