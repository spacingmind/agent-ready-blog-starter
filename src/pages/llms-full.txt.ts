import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildLlmsFullTxt } from "../lib/agent/discovery";
import { listPublished } from "../lib/content/service";
import type { Article } from "../lib/content/types";
import { getSiteConfig } from "../lib/i18n";

async function allPublishedByLocale(db: D1Database, locale: string, now: Date): Promise<Article[]> {
  const items: Article[] = [];
  let offset = 0;
  for (;;) {
    const batch = await listPublished(db, { locale, limit: 200, offset, now });
    items.push(...batch);
    if (batch.length < 200) break;
    offset += batch.length;
  }
  return items;
}

export const GET: APIRoute = async ({ request }) => {
  const site = getSiteConfig(env, new URL(request.url).origin);
  const now = new Date();
  const byLocale: Record<string, Article[]> = {};
  for (const locale of site.locales) {
    byLocale[locale] = (await allPublishedByLocale(env.DB, locale, now)).filter((a) => !a.noindex);
  }
  return new Response(buildLlmsFullTxt(site, byLocale), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
