import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { authenticateRequest } from "../../lib/auth/keys";
import { apiErrorResponse } from "../../lib/api/errors";
import { handleMcpJsonRpc } from "../../lib/mcp/protocol";
import { buildAdminMcpTools } from "../../lib/mcp/admin-tools";
import { getSiteConfig } from "../../lib/i18n";

export const POST: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    const site = getSiteConfig(env);
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });
    return handleMcpJsonRpc(request, { name: site.name, version: "1.0.0" }, tools);
  } catch (err) {
    return apiErrorResponse(err);
  }
};