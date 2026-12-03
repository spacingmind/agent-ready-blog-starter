export type ArticleStatus = "draft" | "published";

export interface Article {
  id: string;
  translationKey: string;
  locale: string;
  slug: string;
  title: string;
  description: string;
  bodyMarkdown: string;
  coverMediaId: string | null;
  author: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  focusKeyword: string | null;
  ogImageMediaId: string | null;
  noindex: boolean;
  status: ArticleStatus;
  /** ISO 8601 UTC. A future value on a published article means "scheduled". */
  publishedAt: string | null;
  version: number;
  previewToken: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  tags: string[];
}

/** A published sibling of an article in another locale (for hreflang / language switcher). */
export interface Translation {
  locale: string;
  slug: string;
  title: string;
}

/** Result of resolving a public URL slug. */
export type SlugResolution =
  | { kind: "article"; article: Article }
  | { kind: "redirect"; slug: string } // 301 to the article's current slug
  | { kind: "gone" } // 410: hard-deleted
  | { kind: "missing" }; // 404
