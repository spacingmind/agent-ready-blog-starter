import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildMcpServerCard } from "../../../lib/mcp/public-tools";
import { getSiteConfig } from "../../../lib/i18n";

export const GET: APIRoute = ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  const card = buildMcpServerCard(site);
  return new Response(JSON.stringify(card), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};