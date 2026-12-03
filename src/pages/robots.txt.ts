import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildRobotsTxt } from "../lib/agent/discovery";
import { getSiteConfig } from "../lib/i18n";

export const GET: APIRoute = ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  const vars = env as { CONTENT_SIGNAL?: string; AI_BOTS_POLICY?: string };
  const opts: { contentSignal?: string; aiBotsPolicy?: string } = {};
  if (vars.CONTENT_SIGNAL !== undefined) opts.contentSignal = vars.CONTENT_SIGNAL;
  if (vars.AI_BOTS_POLICY !== undefined) opts.aiBotsPolicy = vars.AI_BOTS_POLICY;
  const body = buildRobotsTxt(site, Object.keys(opts).length > 0 ? opts : undefined);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
