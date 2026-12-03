import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { onArticleMutated } from "../../../../../lib/agent/hooks";
import { isPubliclyVisible, mapCreateArticleBody, mapPatchArticleBody, rateLimitFromEnv } from "../../../../../lib/api/article-input";
import { ApiError, apiErrorResponse } from "../../../../../lib/api/errors";
import {
  articleEtag,
  checkWriteRateLimit,
  jsonResponse,
  parseExpectedVersion,
  parseJsonBody,
  serializeArticle,
} from "../../../../../lib/api/http";
import { authenticateRequest, requireScope } from "../../../../../lib/auth/keys";
import { deleteArticle, getArticleById, patchArticle, upsertArticle } from "../../../../../lib/content/service";
import { getSiteConfig } from "../../../../../lib/i18n";

export const GET: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing article id");
    const article = await getArticleById(env.DB, id);
    if (!article) throw new ApiError(404, "not_found", "Article not found");
    if (!isPubliclyVisible(article) && !key.scopes.includes("read_drafts")) {
      throw new ApiError(403, "insufficient_scope", "Missing scope: read_drafts");
    }
    const site = getSiteConfig(env, new URL(request.url).origin);
    return jsonResponse(serializeArticle(article, site.url), {
      headers: { ETag: articleEtag(article.version) },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
};

export const PUT: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "write");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing article id");
    const raw = await parseJsonBody<Record<string, unknown>>(request);
    const expectedVersion = parseExpectedVersion(request, raw.version);
    const input = mapCreateArticleBody(raw);
    if (input.status === "published") {
      requireScope(key, "publish");
      if (!input.publishedAt) input.publishedAt = new Date().toISOString();
    } else if (input.status === "draft") {
      const existing = await getArticleById(env.DB, id);
      if (existing && existing.status === "published") {
        requireScope(key, "publish");
      }
    }
    const site = getSiteConfig(env, new URL(request.url).origin);
    const before = await getArticleById(env.DB, id);
    const { article, created, seoWarnings } = await upsertArticle(env.DB, id, input, {
      locales: site.locales,
      siteUrl: site.url,
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    });
    if (article.status === "published" || before?.status === "published") {
      await onArticleMutated(env, site, {
        locale: article.locale,
        slug: article.slug,
        ...(before ? { oldSlug: before.slug } : {}),
        pingSearchEngines: article.status === "published",
      });
    }
    return jsonResponse(
      { ...serializeArticle(article, site.url), seo_warnings: seoWarnings },
      { status: created ? 201 : 200, headers: { ETag: articleEtag(article.version) } },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
};

export const PATCH: APIRoute = async ({ request, params }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "write");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing article id");
    const raw = await parseJsonBody<Record<string, unknown>>(request);
    const expectedVersion = parseExpectedVersion(request, raw.version);
    const patch = mapPatchArticleBody(raw);
    const site = getSiteConfig(env, new URL(request.url).origin);
    const before = await getArticleById(env.DB, id);
    const { article, seoWarnings } = await patchArticle(env.DB, id, patch, {
      locales: site.locales,
      siteUrl: site.url,
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    });
    if (article.status === "published") {
      await onArticleMutated(env, site, {
        locale: article.locale,
        slug: article.slug,
        ...(before ? { oldSlug: before.slug } : {}),
        pingSearchEngines: true,
      });
    }
    return jsonResponse(
      { ...serializeArticle(article, site.url), seo_warnings: seoWarnings },
      { status: 200, headers: { ETag: articleEtag(article.version) } },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
};

export const DELETE: APIRoute = async ({ request, params, url }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "delete");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const id = params.id;
    if (!id) throw new ApiError(400, "bad_request", "Missing article id");
    const hard = url.searchParams.get("hard") === "true";
    const expectedVersion = parseExpectedVersion(request);
    const before = await getArticleById(env.DB, id, { includeDeleted: true });
    const result = await deleteArticle(env.DB, id, {
      hard,
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    });
    if (before) {
      const site = getSiteConfig(env, new URL(request.url).origin);
      await onArticleMutated(env, site, { locale: before.locale, slug: before.slug, pingSearchEngines: true });
    }
    return jsonResponse(result, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
