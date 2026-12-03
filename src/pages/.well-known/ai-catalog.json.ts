import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildAiCatalog } from "../../lib/agent/discovery";
import { getSiteConfig } from "../../lib/i18n";

export const GET: APIRoute = () => {
  const site = getSiteConfig(env);
  return new Response(JSON.stringify(buildAiCatalog(site), null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
