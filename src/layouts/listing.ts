import { listPublished } from "../lib/content/service";
import type { Article } from "../lib/content/types";

interface CardRow {
  slug: string;
  title: string;
  published_at: string;
  seo_description: string | null;
  body_markdown: string;
  cover_media_id: string | null;
  tags: string;
}

type Card = Pick<Article, "slug" | "title" | "publishedAt" | "seoDescription" | "bodyMarkdown" | "coverMediaId" | "tags">;

const pageSize = 10;

export async function loadListing(db: D1Database, locale: string, page: number, tag?: string) {
  const offset = (page - 1) * pageSize;
  if (page < 1 || !Number.isSafeInteger(offset) || tag === "") return null;
  if (tag !== undefined) {
    const articles = await listPublished(db, { locale, tag, limit: pageSize });
    return articles.length ? { articles, hasNext: false } : null;
  }

  // The content service has no offset yet. Mirror its visibility and ordering
  // for the paginated index, and fetch one extra row to detect a next page.
  const { results } = await db.prepare(
    `SELECT a.slug, a.title, a.published_at, a.seo_description, a.body_markdown, a.cover_media_id,
            (SELECT json_group_array(t.tag ORDER BY t.tag) FROM article_tags t WHERE t.article_id = a.id) AS tags
       FROM articles a
      WHERE a.locale = ? AND a.status = 'published' AND a.published_at <= ? AND a.deleted_at IS NULL
      ORDER BY a.published_at DESC, a.id
      LIMIT ? OFFSET ?`,
  ).bind(locale, new Date().toISOString(), pageSize + 1, offset).all<CardRow>();
  const articles = results.slice(0, pageSize).map<Card>((row) => ({
    slug: row.slug,
    title: row.title,
    publishedAt: row.published_at,
    seoDescription: row.seo_description,
    bodyMarkdown: row.body_markdown,
    coverMediaId: row.cover_media_id,
    tags: JSON.parse(row.tags) as string[],
  }));
  if (page > 1 && articles.length === 0) return null;
  return { articles, hasNext: results.length > pageSize };
}
