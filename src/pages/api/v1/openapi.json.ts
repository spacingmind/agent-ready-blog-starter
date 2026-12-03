import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildOpenApiSpec } from "../../../lib/api/openapi";
import { getSiteConfig } from "../../../lib/i18n";

export const GET: APIRoute = ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  return new Response(JSON.stringify(buildOpenApiSpec(site.url), null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
