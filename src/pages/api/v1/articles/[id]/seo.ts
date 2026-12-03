import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isPubliclyVisible } from "../../../../../lib/api/article-input";
import { ApiError, apiErrorResponse } from "../../../../../lib/api/errors";
import { jsonResponse } from "../../../../../lib/api/http";
import { authenticateRequest } from "../../../../../lib/auth/keys";
import { lintArticleSeo } from "../../../../../lib/content/seo-lint";
import { getArticleById } from "../../../../../lib/content/service";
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
    const seoWarnings = lintArticleSeo(article, site.url);
    return jsonResponse({ article_id: article.id, seo_warnings: seoWarnings });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
