import type { Article, SlugResolution, Translation } from "./types";

/**
 * The content service. Every read and (from Content API v1 on) every write goes through
 * this module so validation, i18n and draft hiding exist exactly once.
 *
 * "Public" always means: status = 'published' AND published_at <= now AND not soft-deleted.
 */

interface ArticleRow {
  id: string;
  translation_key: string;
  locale: string;
  slug: string;
  title: string;
  description: string;
  body_markdown: string;
  cover_media_id: string | null;
  author: string | null;
  seo_title: string | null;
  seo_description: string | null;
  focus_keyword: string | null;
  og_image_media_id: string | null;
  noindex: number;
  status: "draft" | "published";
  published_at: string | null;
  version: number;
  preview_token: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

const PUBLIC_FILTER = "a.status = 'published' AND a.published_at <= ?1 AND a.deleted_at IS NULL";

function toArticle(row: ArticleRow, tags: string[]): Article {
  return {
    id: row.id,
    translationKey: row.translation_key,
    locale: row.locale,
    slug: row.slug,
    title: row.title,
    description: row.description,
    bodyMarkdown: row.body_markdown,
    coverMediaId: row.cover_media_id,
    author: row.author,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    focusKeyword: row.focus_keyword,
    ogImageMediaId: row.og_image_media_id,
    noindex: row.noindex === 1,
    status: row.status,
    publishedAt: row.published_at,
    version: row.version,
    previewToken: row.preview_token,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    tags,
  };
}

async function tagsFor(db: D1Database, ids: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (ids.length === 0) return map;
  const placeholders = ids.map(() => "?").join(",");
  const { results } = await db
    .prepare(`SELECT article_id, tag FROM article_tags WHERE article_id IN (${placeholders}) ORDER BY tag`)
    .bind(...ids)
    .all<{ article_id: string; tag: string }>();
  for (const r of results) {
    const list = map.get(r.article_id) ?? [];
    list.push(r.tag);
    map.set(r.article_id, list);
  }
  return map;
}

async function hydrate(db: D1Database, rows: ArticleRow[]): Promise<Article[]> {
  const tags = await tagsFor(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => toArticle(r, tags.get(r.id) ?? []));
}

export interface ListPublishedOptions {
  locale: string;
  tag?: string;
  limit?: number;
  offset?: number;
  now?: Date;
}

/** Newest first. */
export async function listPublished(db: D1Database, opts: ListPublishedOptions): Promise<Article[]> {
  const now = (opts.now ?? new Date()).toISOString();
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const offset = Math.max(Math.trunc(opts.offset ?? 0), 0);
  const tagClause = opts.tag ? "AND EXISTS (SELECT 1 FROM article_tags t WHERE t.article_id = a.id AND t.tag = ?3)" : "";
  const sql = `SELECT a.* FROM articles a WHERE a.locale = ?2 AND ${PUBLIC_FILTER} ${tagClause} ORDER BY a.published_at DESC, a.id LIMIT ${limit} OFFSET ${offset}`;
  const stmt = db.prepare(sql);
  const bound = opts.tag ? stmt.bind(now, opts.locale, opts.tag) : stmt.bind(now, opts.locale);
  const { results } = await bound.all<ArticleRow>();
  return hydrate(db, results);
}

export async function getPublishedBySlug(
  db: D1Database,
  locale: string,
  slug: string,
  now: Date = new Date(),
): Promise<Article | null> {
  const row = await db
    .prepare(`SELECT a.* FROM articles a WHERE a.locale = ?2 AND a.slug = ?3 AND ${PUBLIC_FILTER}`)
    .bind(now.toISOString(), locale, slug)
    .first<ArticleRow>();
  if (!row) return null;
  return (await hydrate(db, [row]))[0] ?? null;
}

/** Published versions of the same article in every locale (including the given one). */
export async function getPublishedTranslations(
  db: D1Database,
  translationKey: string,
  now: Date = new Date(),
): Promise<Translation[]> {
  const { results } = await db
    .prepare(
      `SELECT a.locale, a.slug, a.title FROM articles a WHERE a.translation_key = ?2 AND ${PUBLIC_FILTER} ORDER BY a.locale`,
    )
    .bind(now.toISOString(), translationKey)
    .all<Translation>();
  return results;
}

/** Drafts included; used only by the unguessable /preview/{token} page. Soft-deleted excluded. */
export async function getByPreviewToken(db: D1Database, token: string): Promise<Article | null> {
  const row = await db
    .prepare("SELECT * FROM articles WHERE preview_token = ?1 AND deleted_at IS NULL")
    .bind(token)
    .first<ArticleRow>();
  if (!row) return null;
  return (await hydrate(db, [row]))[0] ?? null;
}

/** Distinct tags used by public articles in a locale, with counts. */
export async function listPublicTags(
  db: D1Database,
  locale: string,
  now: Date = new Date(),
): Promise<{ tag: string; count: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT t.tag AS tag, COUNT(*) AS count FROM article_tags t JOIN articles a ON a.id = t.article_id
       WHERE a.locale = ?2 AND ${PUBLIC_FILTER} GROUP BY t.tag ORDER BY t.tag`,
    )
    .bind(now.toISOString(), locale)
    .all<{ tag: string; count: number }>();
  return results;
}

/**
 * Resolves a public slug: the live article, a 301 to its current slug (old slug from
 * slug_history), 410 (hard-deleted), or missing (404). Soft-deleted, draft and scheduled
 * articles are "missing" on public URLs.
 */
export async function resolveSlug(
  db: D1Database,
  locale: string,
  slug: string,
  now: Date = new Date(),
): Promise<SlugResolution> {
  const article = await getPublishedBySlug(db, locale, slug, now);
  if (article) return { kind: "article", article };
  const hist = await db
    .prepare("SELECT article_id FROM slug_history WHERE locale = ?1 AND slug = ?2")
    .bind(locale, slug)
    .first<{ article_id: string | null }>();
  if (!hist) return { kind: "missing" };
  if (hist.article_id === null) return { kind: "gone" };
  const current = await db
    .prepare(`SELECT a.slug FROM articles a WHERE a.id = ?2 AND a.locale = ?3 AND ${PUBLIC_FILTER}`)
    .bind(now.toISOString(), hist.article_id, locale)
    .first<{ slug: string }>();
  return current ? { kind: "redirect", slug: current.slug } : { kind: "missing" };
}

/** Related posts: same locale, most shared tags first, then newest. Excludes the article itself. */
export async function listRelated(db: D1Database, article: Article, limit = 3, now: Date = new Date()): Promise<Article[]> {
  if (article.tags.length === 0) return [];
  const tagPlaceholders = article.tags.map(() => "?").join(",");
  const { results } = await db
    .prepare(
      `SELECT a.*, COUNT(t.tag) AS shared FROM articles a JOIN article_tags t ON t.article_id = a.id
       WHERE a.locale = ? AND a.id != ? AND a.status = 'published' AND a.published_at <= ? AND a.deleted_at IS NULL
         AND t.tag IN (${tagPlaceholders})
       GROUP BY a.id ORDER BY shared DESC, a.published_at DESC LIMIT ${Math.min(Math.max(limit, 1), 20)}`,
    )
    .bind(article.locale, article.id, now.toISOString(), ...article.tags)
    .all<ArticleRow>();
  return hydrate(db, results);
}

/** Previous (older) and next (newer) public article in the same locale. */
export async function getAdjacent(
  db: D1Database,
  article: Article,
  now: Date = new Date(),
): Promise<{ previous: Article | null; next: Article | null }> {
  const at = article.publishedAt ?? "";
  const iso = now.toISOString();
  const base = `SELECT a.* FROM articles a WHERE a.locale = ?1 AND a.id != ?2 AND a.status = 'published' AND a.published_at <= ?3 AND a.deleted_at IS NULL`;
  const prev = await db
    .prepare(`${base} AND (a.published_at < ?4 OR (a.published_at = ?4 AND a.id < ?2)) ORDER BY a.published_at DESC, a.id DESC LIMIT 1`)
    .bind(article.locale, article.id, iso, at)
    .first<ArticleRow>();
  const next = await db
    .prepare(`${base} AND (a.published_at > ?4 OR (a.published_at = ?4 AND a.id > ?2)) ORDER BY a.published_at ASC, a.id ASC LIMIT 1`)
    .bind(article.locale, article.id, iso, at)
    .first<ArticleRow>();
  const [p, n] = await Promise.all([prev ? hydrate(db, [prev]) : [], next ? hydrate(db, [next]) : []]);
  return { previous: p[0] ?? null, next: n[0] ?? null };
}

// helpers
export function normalizeTags(tags: string[] | undefined): string[] {
  const set = new Set<string>();
  for (const t of tags ?? []) {
    const s = slugify(t);
    if (s) set.add(s);
  }
  return [...set].sort();
}
export function extractMediaSha256Refs(bodyMarkdown: string): string[] {
  const out = new Set<string>();
  const re = /\/media\/([0-9a-f]{64})\.[a-z0-9]+/gi;
  let m;
  while ((m = re.exec(bodyMarkdown)) !== null) if (m[1]) out.add(m[1]);
  return [...out];
}
