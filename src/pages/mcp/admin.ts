import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { rateLimitFromEnv } from "../../lib/api/article-input";
import { apiErrorResponse } from "../../lib/api/errors";
import { checkWriteRateLimit } from "../../lib/api/http";
import { authenticateRequest } from "../../lib/auth/keys";
import { getSiteConfig } from "../../lib/i18n";
import { resolveSiteConfig } from "../../site.config";
import type { CoverAiBinding } from "../../lib/media/cover";
import { buildAdminMcpTools } from "../../lib/mcp/admin-tools";
import { handleMcpJsonRpc } from "../../lib/mcp/protocol";

export const POST: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));
    const site = getSiteConfig(env, new URL(request.url).origin);
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key, ai: (env as { AI?: CoverAiBinding }).AI ?? null, userConfig: resolveSiteConfig(env) });
    return handleMcpJsonRpc(request, { name: site.name, version: "1.0.0" }, tools);
  } catch (err) {
    return apiErrorResponse(err);
  }
};