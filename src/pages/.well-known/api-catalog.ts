import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildApiCatalog } from "../../lib/agent/discovery";
import { getSiteConfig } from "../../lib/i18n";

export const GET: APIRoute = ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  return new Response(JSON.stringify(buildApiCatalog(site), null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/linkset+json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
