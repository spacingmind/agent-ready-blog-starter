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
