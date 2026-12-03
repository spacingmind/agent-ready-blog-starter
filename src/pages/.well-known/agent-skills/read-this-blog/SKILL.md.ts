import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildReadThisBlogSkillMd } from "../../../../lib/agent/discovery";
import { getSiteConfig } from "../../../../lib/i18n";

export const GET: APIRoute = () => {
  const site = getSiteConfig(env);
  return new Response(buildReadThisBlogSkillMd(site), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
