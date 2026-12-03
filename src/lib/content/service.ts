import type { Article, SlugResolution, Translation, SeoWarning, CreateArticleInput, PatchArticleInput, ListArticlesOptions, ListArticlesResult } from "./types";
import { slugify, isValidSlug } from "../slug";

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

import { ApiError } from "../api/errors";
import { lintArticleSeo } from "./seo-lint";

function nowIso(d?: Date): string { return (d ?? new Date()).toISOString(); }

async function getRow(db: D1Database, id: string, includeDeleted = false): Promise<ArticleRow | null> {
  const sql = includeDeleted ? "SELECT * FROM articles WHERE id = ?1" : "SELECT * FROM articles WHERE id = ?1 AND deleted_at IS NULL";
  return db.prepare(sql).bind(id).first<ArticleRow>();
}

async function hydrateOne(db: D1Database, row: ArticleRow): Promise<Article> {
  return (await hydrate(db, [row]))[0]!;
}

function utf8ByteLength(s: string): number { return new TextEncoder().encode(s).length; }

async function buildSyncMediaStatements(
  db: D1Database,
  articleId: string,
  opts: { coverMediaId: string | null; ogImageMediaId: string | null; bodyMarkdown: string; now: string },
): Promise<D1PreparedStatement[]> {
  const refs = new Set<string>();
  for (const explicitId of [opts.coverMediaId, opts.ogImageMediaId]) {
    if (!explicitId) continue;
    const row = await db.prepare("SELECT id FROM media WHERE id = ?1").bind(explicitId).first<{ id: string }>();
    if (row) refs.add(row.id);
  }
  const hashes = extractMediaSha256Refs(opts.bodyMarkdown);
  for (const h of hashes) {
    const row = await db.prepare("SELECT id FROM media WHERE sha256 = ?1").bind(h).first<{ id: string }>();
    if (row) refs.add(row.id);
  }
  const { results: prev } = await db
    .prepare("SELECT media_id FROM article_media WHERE article_id = ?1")
    .bind(articleId)
    .all<{ media_id: string }>();
  const prevSet = new Set(prev.map((r) => r.media_id));

  const stmts: D1PreparedStatement[] = [
    db.prepare("DELETE FROM article_media WHERE article_id = ?1").bind(articleId),
  ];
  for (const mid of refs) {
    stmts.push(db.prepare("INSERT OR IGNORE INTO article_media (article_id, media_id) VALUES (?1, ?2)").bind(articleId, mid));
    stmts.push(db.prepare("UPDATE media SET unreferenced_since = NULL WHERE id = ?1").bind(mid));
  }
  for (const mid of prevSet) {
    if (refs.has(mid)) continue;
    stmts.push(
      db
        .prepare(
          "UPDATE media SET unreferenced_since = COALESCE(unreferenced_since, ?1) WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM article_media WHERE media_id = ?2)",
        )
        .bind(opts.now, mid),
    );
  }
  return stmts;
}

export async function syncArticleMediaReferences(
  db: D1Database,
  articleId: string,
  opts: { coverMediaId: string | null; ogImageMediaId: string | null; bodyMarkdown: string; now: string },
): Promise<void> {
  const stmts = await buildSyncMediaStatements(db, articleId, opts);
  if (stmts.length > 0) await db.batch(stmts);
}

export async function listArticles(db: D1Database, opts: ListArticlesOptions): Promise<ListArticlesResult> {
  const now = (opts.now ?? new Date()).toISOString();
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const includeDrafts = opts.includeDrafts;
  const conditions: string[] = ["a.deleted_at IS NULL"];
  const binds: unknown[] = [];
  if (opts.locale) { conditions.push("a.locale = ?"); binds.push(opts.locale); }
  if (opts.status) { conditions.push("a.status = ?"); binds.push(opts.status); }
  if (opts.tag) { conditions.push("EXISTS (SELECT 1 FROM article_tags t WHERE t.article_id = a.id AND t.tag = ?)"); binds.push(opts.tag); }
  if (opts.q) { conditions.push("(a.title LIKE ? OR a.description LIKE ? OR a.body_markdown LIKE ?)"); const q = `%${opts.q}%`; binds.push(q, q, q); }
  if (!includeDrafts) { conditions.push("a.status = 'published' AND a.published_at <= ?"); binds.push(now); }

  // cursor
  let cursorClause = "";
  if (opts.cursor) {
    try {
      const decoded = atob(opts.cursor.replace(/-/g, "+").replace(/_/g, "/"));
      const [ts, id] = decoded.split("|");
      cursorClause = " AND (a.updated_at < ? OR (a.updated_at = ? AND a.id < ?))";
      binds.push(ts, ts, id);
    } catch {}
  }

  const where = conditions.join(" AND ");
  const sql = `SELECT a.* FROM articles a WHERE ${where}${cursorClause} ORDER BY a.updated_at DESC, a.id DESC LIMIT ${limit + 1}`;
  const stmt = db.prepare(sql);
  const { results } = await stmt.bind(...binds).all<ArticleRow>();
  const rows = results.slice(0, limit);
  const articles = await hydrate(db, rows);
  let nextCursor: string | null = null;
  if (results.length > limit) {
    const last = rows[rows.length - 1];
    if (last) {
      const raw = `${last.updated_at}|${last.id}`;
      nextCursor = btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
  }
  return { items: articles, nextCursor };
}

export async function getArticleById(db: D1Database, id: string, opts?: { includeDeleted?: boolean }): Promise<Article | null> {
  const row = await getRow(db, id, opts?.includeDeleted ?? false);
  if (!row) return null;
  return hydrateOne(db, row);
}

export async function createArticle(db: D1Database, input: CreateArticleInput, opts: { locales: string[]; siteUrl?: string; now?: Date }): Promise<{ article: Article; seoWarnings: SeoWarning[] }> {
  if (!input.title || !input.title.trim()) throw new ApiError(422, "validation_failed", "title required");
  if (!opts.locales.includes(input.locale)) throw new ApiError(422, "validation_failed", "invalid locale");
  if (typeof input.bodyMarkdown !== "string") throw new ApiError(422, "validation_failed", "bodyMarkdown required");
  if (utf8ByteLength(input.bodyMarkdown) > 1_048_576) throw new ApiError(413, "too_large", "body too large");
  const slug = input.slug ? input.slug : slugify(input.title);
  if (!slug || !isValidSlug(slug)) throw new ApiError(422, "validation_failed", "invalid slug");

  // uniqueness slug per locale
  const existingSlug = await db.prepare("SELECT id FROM articles WHERE locale = ?1 AND slug = ?2 AND deleted_at IS NULL").bind(input.locale, slug).first();
  if (existingSlug) throw new ApiError(409, "slug_taken", "slug taken");
  const tk = input.translationKey ?? (input.id ?? crypto.randomUUID());
  const existingTk = await db.prepare("SELECT id FROM articles WHERE translation_key = ?1 AND locale = ?2 AND deleted_at IS NULL").bind(tk, input.locale).first();
  if (existingTk) throw new ApiError(409, "translation_conflict", "translation conflict");

  const id = input.id ?? crypto.randomUUID();
  const previewToken = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = nowIso(opts.now);
  const tags = normalizeTags(input.tags);
  const mediaStmts = await buildSyncMediaStatements(db, id, {
    coverMediaId: input.coverMediaId ?? null,
    ogImageMediaId: input.ogImageMediaId ?? null,
    bodyMarkdown: input.bodyMarkdown,
    now,
  });
  const stmts: D1PreparedStatement[] = [
    db.prepare(`INSERT INTO articles (id, translation_key, locale, slug, title, description, body_markdown, cover_media_id, author, seo_title, seo_description, focus_keyword, og_image_media_id, noindex, status, published_at, version, preview_token, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(
        id, tk, input.locale, slug, input.title, input.description ?? "", input.bodyMarkdown,
        input.coverMediaId ?? null, input.author ?? null, input.seoTitle ?? null, input.seoDescription ?? null,
        input.focusKeyword ?? null, input.ogImageMediaId ?? null, input.noindex ? 1 : 0,
        input.status ?? "draft", input.publishedAt ?? null, 1, previewToken, now, now,
      ),
    ...tags.map((t) => db.prepare("INSERT OR IGNORE INTO article_tags (article_id, tag) VALUES (?,?)").bind(id, t)),
    ...mediaStmts,
  ];
  await db.batch(stmts);
  const article = await getArticleById(db, id);
  const seoWarnings = lintArticleSeo(article!, opts.siteUrl);
  return { article: article!, seoWarnings };
}

export async function upsertArticle(db: D1Database, id: string, input: Omit<CreateArticleInput, "id">, opts: { locales: string[]; expectedVersion?: number; siteUrl?: string; now?: Date }): Promise<{ article: Article; created: boolean; seoWarnings: SeoWarning[] }> {
  const existing = await getRow(db, id, false);
  if (!existing) {
    if (opts.expectedVersion !== undefined) throw new ApiError(409, "version_conflict", "version conflict");
    const created = await createArticle(db, { ...input, id } as CreateArticleInput, { locales: opts.locales, ...(opts.siteUrl !== undefined ? { siteUrl: opts.siteUrl } : {}), ...(opts.now !== undefined ? { now: opts.now } : {}) });
    return { article: created.article, created: true, seoWarnings: created.seoWarnings };
  }
  if (opts.expectedVersion !== undefined && existing.version !== opts.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
  }
  // update
  const now = nowIso(opts.now);
  // validate before mutating slug_history or articles
  if (input.locale && !opts.locales.includes(input.locale)) throw new ApiError(422, "validation_failed", "invalid locale");
  const locale = input.locale ?? existing.locale;
  const title = input.title ?? existing.title;
  const bodyMarkdown = input.bodyMarkdown ?? existing.body_markdown;
  if (utf8ByteLength(bodyMarkdown) > 1_048_576) throw new ApiError(413, "too_large", "body too large");
  const slug = input.slug ? input.slug : existing.slug;
  if (input.slug && !isValidSlug(slug)) throw new ApiError(422, "validation_failed", "invalid slug");
  // uniqueness checks if changed
  if (slug !== existing.slug || locale !== existing.locale) {
    const dup = await db.prepare("SELECT id FROM articles WHERE locale = ?1 AND slug = ?2 AND deleted_at IS NULL AND id != ?3").bind(locale, slug, id).first();
    if (dup) throw new ApiError(409, "slug_taken", "slug taken");
  }
  const tk = input.translationKey ?? existing.translation_key;
  if (tk !== existing.translation_key || locale !== existing.locale) {
    const dupTk = await db.prepare("SELECT id FROM articles WHERE translation_key = ?1 AND locale = ?2 AND deleted_at IS NULL AND id != ?3").bind(tk, locale, id).first();
    if (dupTk) throw new ApiError(409, "translation_conflict", "translation conflict");
  }
  const nextCover = input.coverMediaId !== undefined ? input.coverMediaId : existing.cover_media_id;
  const nextOg = input.ogImageMediaId !== undefined ? input.ogImageMediaId : existing.og_image_media_id;
  const mediaStmts = await buildSyncMediaStatements(db, id, {
    coverMediaId: nextCover,
    ogImageMediaId: nextOg,
    bodyMarkdown,
    now,
  });
  const stmts: D1PreparedStatement[] = [];
  if (slug !== existing.slug) {
    stmts.push(
      db.prepare("INSERT OR REPLACE INTO slug_history (locale, slug, article_id, created_at) VALUES (?,?,?,?)")
        .bind(existing.locale, existing.slug, existing.id, now),
    );
  }
  stmts.push(
    db.prepare(`UPDATE articles SET translation_key=?, locale=?, slug=?, title=?, description=?, body_markdown=?, cover_media_id=?, author=?, seo_title=?, seo_description=?, focus_keyword=?, og_image_media_id=?, noindex=?, status=?, published_at=?, version=?, updated_at=? WHERE id=?`)
      .bind(
        tk, locale, slug, title, input.description ?? existing.description, bodyMarkdown,
        nextCover,
        input.author !== undefined ? input.author : existing.author,
        input.seoTitle !== undefined ? input.seoTitle : existing.seo_title,
        input.seoDescription !== undefined ? input.seoDescription : existing.seo_description,
        input.focusKeyword !== undefined ? input.focusKeyword : existing.focus_keyword,
        nextOg,
        input.noindex !== undefined ? (input.noindex ? 1 : 0) : existing.noindex,
        input.status ?? existing.status,
        input.publishedAt !== undefined ? input.publishedAt : existing.published_at,
        existing.version + 1, now, id,
      ),
  );
  const tags = input.tags !== undefined ? normalizeTags(input.tags) : null;
  if (tags) {
    stmts.push(db.prepare("DELETE FROM article_tags WHERE article_id = ?1").bind(id));
    for (const t of tags) {
      stmts.push(db.prepare("INSERT OR IGNORE INTO article_tags (article_id, tag) VALUES (?,?)").bind(id, t));
    }
  }
  stmts.push(...mediaStmts);
  await db.batch(stmts);
  const article = await getArticleById(db, id);
  const seoWarnings = lintArticleSeo(article!, opts.siteUrl);
  return { article: article!, created: false, seoWarnings };
}

export async function patchArticle(db: D1Database, id: string, patch: PatchArticleInput, opts: { locales: string[]; expectedVersion?: number; siteUrl?: string; now?: Date }): Promise<{ article: Article; seoWarnings: SeoWarning[] }> {
  const existing = await getRow(db, id, false);
  if (!existing) throw new ApiError(404, "not_found", "not found");
  if (opts.expectedVersion !== undefined && existing.version !== opts.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
  }
  // body version check via patch.version
  if (patch.version !== undefined && patch.version !== existing.version) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
  }
  const now = nowIso(opts.now);
  const locale = patch.locale ?? existing.locale;
  if (patch.locale && !opts.locales.includes(patch.locale)) throw new ApiError(422, "validation_failed", "invalid locale");
  const title = patch.title ?? existing.title;
  const bodyMarkdown = patch.bodyMarkdown ?? existing.body_markdown;
  if (utf8ByteLength(bodyMarkdown) > 1_048_576) throw new ApiError(413, "too_large", "body too large");
  let slug = existing.slug;
  if (patch.slug !== undefined) {
    slug = patch.slug;
    if (!isValidSlug(slug)) throw new ApiError(422, "validation_failed", "invalid slug");
  }
  const tk = patch.translationKey ?? existing.translation_key;
  if (tk !== existing.translation_key || locale !== existing.locale) {
    const dupTk = await db.prepare("SELECT id FROM articles WHERE translation_key = ?1 AND locale = ?2 AND deleted_at IS NULL AND id != ?3").bind(tk, locale, id).first();
    if (dupTk) throw new ApiError(409, "translation_conflict", "translation conflict");
  }
  if (slug !== existing.slug || locale !== existing.locale) {
    const dup = await db.prepare("SELECT id FROM articles WHERE locale = ?1 AND slug = ?2 AND deleted_at IS NULL AND id != ?3").bind(locale, slug, id).first();
    if (dup) throw new ApiError(409, "slug_taken", "slug taken");
  }
  const nextCover = patch.coverMediaId !== undefined ? patch.coverMediaId : existing.cover_media_id;
  const nextOg = patch.ogImageMediaId !== undefined ? patch.ogImageMediaId : existing.og_image_media_id;
  const mediaStmts = await buildSyncMediaStatements(db, id, {
    coverMediaId: nextCover,
    ogImageMediaId: nextOg,
    bodyMarkdown,
    now,
  });
  const stmts: D1PreparedStatement[] = [];
  if (slug !== existing.slug) {
    stmts.push(
      db.prepare("INSERT OR REPLACE INTO slug_history (locale, slug, article_id, created_at) VALUES (?,?,?,?)")
        .bind(existing.locale, existing.slug, existing.id, now),
    );
  }
  stmts.push(
    db.prepare(`UPDATE articles SET translation_key=?, locale=?, slug=?, title=?, description=?, body_markdown=?, cover_media_id=?, author=?, seo_title=?, seo_description=?, focus_keyword=?, og_image_media_id=?, noindex=?, version=?, updated_at=? WHERE id=?`)
      .bind(
        tk, locale, slug, title,
        patch.description !== undefined ? patch.description : existing.description,
        bodyMarkdown,
        nextCover,
        patch.author !== undefined ? patch.author : existing.author,
        patch.seoTitle !== undefined ? patch.seoTitle : existing.seo_title,
        patch.seoDescription !== undefined ? patch.seoDescription : existing.seo_description,
        patch.focusKeyword !== undefined ? patch.focusKeyword : existing.focus_keyword,
        nextOg,
        patch.noindex !== undefined ? (patch.noindex ? 1 : 0) : existing.noindex,
        existing.version + 1, now, id,
      ),
  );
  if (patch.tags !== undefined) {
    stmts.push(db.prepare("DELETE FROM article_tags WHERE article_id = ?1").bind(id));
    for (const t of normalizeTags(patch.tags)) {
      stmts.push(db.prepare("INSERT OR IGNORE INTO article_tags (article_id, tag) VALUES (?,?)").bind(id, t));
    }
  }
  stmts.push(...mediaStmts);
  await db.batch(stmts);
  const article = await getArticleById(db, id);
  const seoWarnings = lintArticleSeo(article!, opts.siteUrl);
  return { article: article!, seoWarnings };
}

export async function publishArticle(db: D1Database, id: string, opts?: { publishedAt?: string; expectedVersion?: number; siteUrl?: string; now?: Date }): Promise<{ article: Article; seoWarnings: SeoWarning[] }> {
  const existing = await getRow(db, id, false);
  if (!existing) throw new ApiError(404, "not_found", "not found");
  if (opts?.expectedVersion !== undefined && existing.version !== opts.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
  }
  let publishedAt = opts?.publishedAt ?? existing.published_at ?? nowIso(opts?.now);
  if (opts?.publishedAt) {
    const parsed = Date.parse(opts.publishedAt);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(opts.publishedAt) || Number.isNaN(parsed)) {
      throw new ApiError(422, "validation_failed", "invalid publishedAt");
    }
    publishedAt = new Date(parsed).toISOString();
  }
  const now = nowIso(opts?.now);
  await db.batch([
    db.prepare("UPDATE articles SET status='published', published_at=?, version=version+1, updated_at=? WHERE id=?").bind(publishedAt, now, id),
  ]);
  const article = await getArticleById(db, id);
  const seoWarnings = lintArticleSeo(article!, opts?.siteUrl);
  return { article: article!, seoWarnings };
}

export async function unpublishArticle(db: D1Database, id: string, opts?: { expectedVersion?: number; now?: Date }): Promise<Article> {
  const existing = await getRow(db, id, false);
  if (!existing) throw new ApiError(404, "not_found", "not found");
  if (opts?.expectedVersion !== undefined && existing.version !== opts.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
  }
  const now = nowIso(opts?.now);
  await db.batch([
    db.prepare("UPDATE articles SET status='draft', version=version+1, updated_at=? WHERE id=?").bind(now, id),
  ]);
  return (await getArticleById(db, id))!;
}

export async function deleteArticle(db: D1Database, id: string, opts: { hard: boolean; expectedVersion?: number; now?: Date }): Promise<{ deleted: true; hard: boolean }> {
  const now = nowIso(opts.now);
  if (!opts.hard) {
    const existing = await getRow(db, id, false);
    if (!existing) throw new ApiError(404, "not_found", "not found");
    if (opts.expectedVersion !== undefined && existing.version !== opts.expectedVersion) {
      throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
    }
    const { results } = await db.prepare("SELECT media_id FROM article_media WHERE article_id = ?1").bind(id).all<{ media_id: string }>();
    const stmts: D1PreparedStatement[] = [
      db.prepare("UPDATE articles SET deleted_at=?, version=version+1, updated_at=? WHERE id=?").bind(now, now, id),
      db.prepare("DELETE FROM article_media WHERE article_id = ?1").bind(id),
      ...results.map((r) =>
        db.prepare(
          "UPDATE media SET unreferenced_since = COALESCE(unreferenced_since, ?1) WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM article_media WHERE media_id = ?2)",
        ).bind(now, r.media_id),
      ),
    ];
    await db.batch(stmts);
    return { deleted: true, hard: false };
  }
  // hard delete
  const existing = await getRow(db, id, true);
  if (!existing) throw new ApiError(404, "not_found", "not found");
  if (opts.expectedVersion !== undefined && existing.version !== opts.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: existing.version });
  }
  const { results: mediaRows } = await db.prepare("SELECT media_id FROM article_media WHERE article_id = ?1").bind(id).all<{ media_id: string }>();
  const stmts: D1PreparedStatement[] = [
    db.prepare("INSERT OR REPLACE INTO slug_history (locale, slug, article_id, created_at) VALUES (?1, ?2, NULL, ?3)").bind(existing.locale, existing.slug, now),
    db.prepare("UPDATE slug_history SET article_id = NULL WHERE article_id = ?1").bind(id),
    db.prepare("DELETE FROM article_media WHERE article_id = ?1").bind(id),
    db.prepare("DELETE FROM articles WHERE id = ?1").bind(id),
    ...mediaRows.map((r) =>
      db.prepare(
        "UPDATE media SET unreferenced_since = COALESCE(unreferenced_since, ?1) WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM article_media WHERE media_id = ?2)",
      ).bind(now, r.media_id),
    ),
  ];
  await db.batch(stmts);
  return { deleted: true, hard: true };
}

export async function listAllTags(db: D1Database, opts?: { locale?: string; includeDrafts?: boolean; now?: Date }): Promise<{ tag: string; count: number }[]> {
  const now = (opts?.now ?? new Date()).toISOString();
  const conditions: string[] = ["a.deleted_at IS NULL"];
  const binds: unknown[] = [];
  if (opts?.locale) { conditions.push("a.locale = ?"); binds.push(opts.locale); }
  if (!opts?.includeDrafts) { conditions.push("a.status = 'published' AND a.published_at <= ?"); binds.push(now); }
  const where = conditions.join(" AND ");
  const { results } = await db.prepare(`SELECT t.tag AS tag, COUNT(*) AS count FROM article_tags t JOIN articles a ON a.id = t.article_id WHERE ${where} GROUP BY t.tag ORDER BY t.tag`).bind(...binds).all<{ tag: string; count: number }>();
  return results;
}
