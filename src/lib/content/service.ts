import type { Article, Translation } from "./types";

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
  now?: Date;
}

/** Newest first. */
export async function listPublished(db: D1Database, opts: ListPublishedOptions): Promise<Article[]> {
  const now = (opts.now ?? new Date()).toISOString();
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const tagClause = opts.tag ? "AND EXISTS (SELECT 1 FROM article_tags t WHERE t.article_id = a.id AND t.tag = ?3)" : "";
  const sql = `SELECT a.* FROM articles a WHERE a.locale = ?2 AND ${PUBLIC_FILTER} ${tagClause} ORDER BY a.published_at DESC, a.id LIMIT ${limit}`;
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
