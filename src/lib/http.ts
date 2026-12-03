import type { Article } from "./content/types";
import type { SiteConfig } from "./i18n";
import { isLocale } from "./i18n";
import { excerptFromMarkdown } from "./markdown";

export function blogPath(locale: string, page = 1): string {
  return page === 1 ? `/${locale}/blog` : `/${locale}/blog/page/${page}`;
}

export function articlePath(locale: string, slug: string): string {
  return `${blogPath(locale)}/${encodeURIComponent(slug)}`;
}

export function tagPath(locale: string, tag: string): string {
  return `${blogPath(locale)}/tag/${encodeURIComponent(tag)}`;
}

export function localeFromPath(site: SiteConfig, path: string): string {
  const prefix = path.split("/")[1]?.toLowerCase();
  return isLocale(site, prefix) ? prefix : site.defaultLocale;
}

export function articleExcerpt(article: Pick<Article, "seoDescription" | "description" | "bodyMarkdown">): string {
  return article.seoDescription || article.description || excerptFromMarkdown(article.bodyMarkdown, 160);
}

export function dateLabel(locale: string, date: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(date));
}
