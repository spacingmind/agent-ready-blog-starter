import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { apiErrorResponse } from "../../../lib/api/errors";
import { jsonResponse } from "../../../lib/api/http";
import { authenticateRequest } from "../../../lib/auth/keys";
import { getSiteConfig } from "../../../lib/i18n";

export const GET: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    const site = getSiteConfig(env, new URL(request.url).origin);
    return jsonResponse({
      name: site.name,
      url: site.url,
      locales: site.locales,
      default_locale: site.defaultLocale,
      scopes: key.scopes,
      links: {
        style: `${site.url}/content/STYLE.md`,
        rules: `${site.url}/content/RULES.md`,
        frontmatter_schema: `${site.url}/api/v1/frontmatter.schema.json`,
        openapi: `${site.url}/api/v1/openapi.json`,
      },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
};
