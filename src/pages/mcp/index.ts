import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { handleMcpJsonRpc } from "../../lib/mcp/protocol";
import { buildPublicMcpTools } from "../../lib/mcp/public-tools";
import { getSiteConfig } from "../../lib/i18n";

export const POST: APIRoute = async ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  const tools = buildPublicMcpTools(env.DB, site);
  return handleMcpJsonRpc(request, { name: site.name, version: "1.0.0" }, tools);
};

export const GET: APIRoute = () =>
  new Response("Method Not Allowed", { status: 405, headers: { "Content-Type": "text/plain; charset=utf-8" } });