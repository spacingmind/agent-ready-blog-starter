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
  imageUrl?: string | undefined;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Truncates to at most `limit` UTF-16 units on a grapheme boundary, ending with an ellipsis. */
function truncate(text: string, limit: number): string {
  const normalized = text.normalize("NFC");
  if (normalized.length <= limit) return normalized;
  if (limit < 2) return "";
  let out = "";
  for (const { segment } of segmenter.segment(normalized)) {
    if (out.length + segment.length > limit - 1) break;
    out += segment;
  }
  return `${out.trimEnd()}…`;
}

/** Smallest title budget worth showing before the site-name suffix; below it the suffix is dropped. */
const MIN_TITLE_BUDGET = 15;

export function buildSeo(site: SiteConfig, locale: string, page: PageMetadata) {
  const absolute = (path: string) => new URL(path, site.url).href;
  const siteTitle = truncate(site.name, 60);
  const suffix = ` · ${siteTitle}`;
  const budget = 60 - suffix.length;
  const title = budget >= MIN_TITLE_BUDGET ? `${truncate(page.title, budget)}${suffix}` : truncate(page.title, 60);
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
    ...(page.imageUrl ? [{ property: "og:image", content: page.imageUrl }] : []),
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
    twitterTitle: article ? (article.seoTitle ?? article.title) : undefined,
    twitterDescription: article ? description : undefined,
    twitterImage: article ? page.imageUrl : undefined,
  };
}
