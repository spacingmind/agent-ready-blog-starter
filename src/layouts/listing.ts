import { listPublished } from "../lib/content/service";

const pageSize = 10;

export async function loadListing(db: D1Database, locale: string, page: number, tag?: string) {
  const offset = (page - 1) * pageSize;
  if (page < 1 || !Number.isSafeInteger(offset) || tag === "") return null;
  if (tag !== undefined) {
    const articles = await listPublished(db, { locale, tag, limit: pageSize });
    return articles.length ? { articles, hasNext: false } : null;
  }

  const rows = await listPublished(db, { locale, limit: pageSize + 1, offset });
  const articles = rows.slice(0, pageSize);
  if (page > 1 && articles.length === 0) return null;
  return { articles, hasNext: rows.length > pageSize };
}
