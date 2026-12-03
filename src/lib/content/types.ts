export type ArticleStatus = "draft" | "published";

export type ApiScope = "read_drafts" | "write" | "publish" | "delete" | "admin";

export const ALL_SCOPES: readonly ApiScope[] = [
  "read_drafts",
  "write",
  "publish",
  "delete",
  "admin",
] as const;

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

export interface SeoWarning {
  code: string;
  field?: string;
  message: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: ApiScope[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AuthenticatedKey {
  id: string;
  name: string;
  scopes: ApiScope[];
  isBootstrap: boolean;
}

export interface MediaRecord {
  id: string;
  sha256: string;
  r2Key: string;
  url: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  sourceUrl: string | null;
  createdAt: string;
  unreferencedSince: string | null;
}

export interface CreateArticleInput {
  id?: string;
  translationKey?: string;
  locale: string;
  slug?: string;
  title: string;
  description?: string;
  bodyMarkdown: string;
  coverMediaId?: string | null;
  author?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  focusKeyword?: string | null;
  ogImageMediaId?: string | null;
  noindex?: boolean;
  tags?: string[];
  status?: ArticleStatus;
  publishedAt?: string | null;
}

export interface PatchArticleInput {
  translationKey?: string;
  locale?: string;
  slug?: string;
  title?: string;
  description?: string;
  bodyMarkdown?: string;
  coverMediaId?: string | null;
  author?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  focusKeyword?: string | null;
  ogImageMediaId?: string | null;
  noindex?: boolean;
  tags?: string[];
  version?: number;
}

export interface ListArticlesOptions {
  locale?: string;
  status?: ArticleStatus;
  tag?: string;
  q?: string;
  includeDrafts: boolean;
  cursor?: string;
  limit?: number;
  now?: Date;
}

export interface ListArticlesResult {
  items: Article[];
  nextCursor: string | null;
}
