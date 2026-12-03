import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { apiErrorResponse } from "../../../lib/api/errors";
import { jsonResponse } from "../../../lib/api/http";
import { authenticateRequest } from "../../../lib/auth/keys";
import { listAllTags } from "../../../lib/content/service";

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    const locale = url.searchParams.get("locale") ?? undefined;
    const includeDrafts = key.scopes.includes("read_drafts");
    const items = await listAllTags(env.DB, {
      ...(locale ? { locale } : {}),
      includeDrafts,
    });
    return jsonResponse({ items });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
