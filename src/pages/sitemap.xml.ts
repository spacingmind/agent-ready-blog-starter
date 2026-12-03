import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { buildSitemapXml, type SitemapEntry } from "../lib/agent/discovery";
import { listPublished, listPublicTags } from "../lib/content/service";
import type { Article } from "../lib/content/types";
import { articlePath, blogPath, tagPath } from "../lib/http";
import { getSiteConfig } from "../lib/i18n";
import { getMediaById } from "../lib/media/service";

function firstImageUrl(bodyMarkdown: string): string | null {
  const md = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(bodyMarkdown);
  if (md?.[1]) return md[1];
  const html = /<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(bodyMarkdown);
  return html?.[1] ?? null;
}

function toAbsoluteUrl(siteUrl: string, url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `${siteUrl}${url}`;
  return `${siteUrl}/${url}`;
}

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
  const byLocale = new Map<string, Article[]>();
  for (const locale of site.locales) {
    byLocale.set(locale, await allPublishedByLocale(env.DB, locale, now));
  }

  const entries: SitemapEntry[] = [];

  const blogAlternates = site.locales.map((locale) => ({
    locale,
    href: `${site.url}${blogPath(locale)}`,
  }));
  blogAlternates.push({ locale: "x-default", href: `${site.url}${blogPath(site.defaultLocale)}` });
  for (const locale of site.locales) {
    entries.push({
      loc: `${site.url}${blogPath(locale)}`,
      alternates: blogAlternates,
    });
  }

  const allArticles = site.locales.flatMap((locale) => byLocale.get(locale) ?? []);
  const byTranslationKey = new Map<string, Article[]>();
  for (const article of allArticles) {
    const list = byTranslationKey.get(article.translationKey) ?? [];
    list.push(article);
    byTranslationKey.set(article.translationKey, list);
  }

  for (const article of allArticles) {
    if (article.noindex) continue;
    const versions = (byTranslationKey.get(article.translationKey) ?? []).filter((a) => !a.noindex);
    const alternates = versions.map((v) => ({
      locale: v.locale,
      href: `${site.url}${articlePath(v.locale, v.slug)}`,
    }));
    const defaultVersion =
      versions.find((v) => v.locale === site.defaultLocale) ?? versions[0] ?? article;
    alternates.push({
      locale: "x-default",
      href: `${site.url}${articlePath(defaultVersion.locale, defaultVersion.slug)}`,
    });

    const entry: SitemapEntry = {
      loc: `${site.url}${articlePath(article.locale, article.slug)}`,
      lastmod: article.updatedAt,
      alternates,
    };

    let imageUrl: string | null = null;
    let imageTitle: string | undefined;
    if (article.coverMediaId) {
      const media = await getMediaById(env.DB, article.coverMediaId);
      if (media) {
        imageUrl = toAbsoluteUrl(site.url, media.url);
        if (media.alt) imageTitle = media.alt;
      }
    }
    if (!imageUrl) {
      const first = firstImageUrl(article.bodyMarkdown);
      if (first) imageUrl = toAbsoluteUrl(site.url, first);
    }
    if (imageUrl) {
      entry.image = imageTitle ? { loc: imageUrl, title: imageTitle } : { loc: imageUrl };
    }

    entries.push(entry);
  }

  const tagsByLocale = new Map<string, Array<{ tag: string; count: number }>>();
  for (const locale of site.locales) {
    tagsByLocale.set(locale, await listPublicTags(env.DB, locale, now));
  }
  const tagLocales = new Map<string, string[]>();
  for (const locale of site.locales) {
    for (const { tag, count } of tagsByLocale.get(locale) ?? []) {
      if (count < 2) continue;
      const locales = tagLocales.get(tag) ?? [];
      locales.push(locale);
      tagLocales.set(tag, locales);
    }
  }
  for (const [tag, locales] of [...tagLocales.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const alternates = locales
      .slice()
      .sort()
      .map((locale) => ({ locale, href: `${site.url}${tagPath(locale, tag)}` }));
    const defaultTagLocale = locales.includes(site.defaultLocale) ? site.defaultLocale : locales[0];
    if (defaultTagLocale) {
      alternates.push({ locale: "x-default", href: `${site.url}${tagPath(defaultTagLocale, tag)}` });
    }
    for (const locale of locales.slice().sort()) {
      entries.push({
        loc: `${site.url}${tagPath(locale, tag)}`,
        alternates,
      });
    }
  }

  return new Response(buildSitemapXml(site, entries), {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
