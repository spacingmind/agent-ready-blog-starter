import type { Article } from "./content/types";
import type { SiteConfig } from "./i18n";
import { articleExcerpt } from "./http";

export interface Alternate {
  locale: string;
  href: string;
}

export interface PageMetadata {
  title: string;
  description?: string;
  path?: string;
  robots?: string | undefined;
  translations?: Alternate[] | undefined;
  previous?: string | undefined;
  next?: string | undefined;
  article?: Article;
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
  return limit > 0 ? `${cut}…` : "";
}

export function buildSeo(site: SiteConfig, locale: string, page: PageMetadata) {
  const absolute = (path: string) => new URL(path, site.url).href;
  const siteTitle = truncate(site.name, 60);
  const suffix = ` · ${siteTitle}`;
  const title = suffix.length < 60 ? `${truncate(page.title, 60 - suffix.length)}${suffix}` : siteTitle;
  const canonical = page.path ? absolute(page.path) : undefined;
  const translations = page.translations ?? [];
  const defaultVersion = translations.find((version) => version.locale === site.defaultLocale) ?? translations[0];
  const alternates = translations.map(({ locale, href }) => ({ locale, href: absolute(href) }));
  if (defaultVersion) alternates.push({ locale: "x-default", href: absolute(defaultVersion.href) });

  const article = page.article;
  const description = page.description ?? (article ? articleExcerpt(article) : undefined);
  const openGraph = article && canonical ? [
    { property: "og:type", content: "article" },
    { property: "og:title", content: article.seoTitle ?? article.title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    { property: "og:site_name", content: site.name },
    { property: "og:locale", content: locale },
    { property: "article:published_time", content: article.publishedAt },
    { property: "article:modified_time", content: article.updatedAt },
    ...article.tags.map((tag) => ({ property: "article:tag", content: tag })),
  ] : [];

  return {
    title,
    description,
    canonical,
    alternates,
    robots: page.robots ?? (article?.noindex ? "noindex" : undefined),
    previous: page.previous ? absolute(page.previous) : undefined,
    next: page.next ? absolute(page.next) : undefined,
    openGraph,
    twitterCard: article ? "summary_large_image" : undefined,
  };
}
