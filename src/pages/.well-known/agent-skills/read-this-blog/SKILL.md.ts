import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildReadThisBlogSkillMd } from "../../../../lib/agent/discovery";
import { getSiteConfig } from "../../../../lib/i18n";

export const GET: APIRoute = ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  return new Response(buildReadThisBlogSkillMd(site), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
