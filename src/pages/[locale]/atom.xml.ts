import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildAtomXml } from "../../lib/agent/discovery";
import { listPublished } from "../../lib/content/service";
import { getSiteConfig, isLocale } from "../../lib/i18n";

export const GET: APIRoute = async ({ params, request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  const locale = params.locale;
  if (!isLocale(site, locale)) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const articles = (await listPublished(env.DB, { locale, limit: 200, now: new Date() })).filter((a) => !a.noindex);
  return new Response(buildAtomXml(site, locale, articles), {
    status: 200,
    headers: {
      "Content-Type": "application/atom+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
