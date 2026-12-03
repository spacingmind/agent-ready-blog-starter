import type { Article } from "./content/types";
import type { SiteConfig } from "./i18n";
import { articleExcerpt, articlePath } from "./http";

export function serializeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}

export function buildBlogPostingJsonLd(
  site: SiteConfig,
  article: Article,
  opts?: { imageUrl?: string; authorUrl?: string },
): unknown {
  const articleUrl = new URL(articlePath(article.locale, article.slug), site.url).href;
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: article.seoTitle ?? article.title,
    description: article.seoDescription ?? article.description ?? articleExcerpt(article),
    image: opts?.imageUrl,
    author: {
      "@type": "Person",
      name: article.author ?? site.name,
      url: opts?.authorUrl,
    },
    publisher: {
      "@type": "Organization",
      name: site.name,
      url: site.url,
    },
    datePublished: article.publishedAt,
    dateModified: article.updatedAt,
    inLanguage: article.locale,
    keywords: article.tags,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": articleUrl,
    },
  };
}

export function buildBreadcrumbListJsonLd(
  site: SiteConfig,
  items: Array<{ name: string; href?: string }>,
): unknown {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.href ? new URL(item.href, site.url).href : undefined,
    })),
  };
}

export function buildHomeJsonLd(site: SiteConfig, locale: string): unknown[] {
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: site.name,
      url: site.url,
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: site.name,
      url: site.url,
      inLanguage: locale,
    },
  ];
}