import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createArticle, upsertArticle, patchArticle, publishArticle, unpublishArticle, deleteArticle, listArticles, getArticleById, normalizeTags, resolveSlug } from "../src/lib/content/service";
import { ApiError } from "../src/lib/api/errors";

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec("DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM article_media; DELETE FROM articles; DELETE FROM media;");
});

const opts = { locales: ["en", "vi"], now: new Date("2026-01-01T00:00:00.000Z") };

describe("content write", () => {
  it("Vietnamese slug", async () => {
    const { article } = await createArticle(env.DB, { locale: "vi", title: "Tiếng Việt & đường phố", bodyMarkdown: "x ".repeat(120) }, opts);
    expect(article.slug).toBe("tieng-viet-duong-pho");
  });
  it("tag normalization", () => {
    expect(normalizeTags(["Foo Bar", "baz"])).toEqual(["baz", "foo-bar"]);
  });
  it("slug uniqueness 409", async () => {
    await createArticle(env.DB, { locale: "en", title: "Hello World", bodyMarkdown: "x ".repeat(120) }, opts);
    await expect(createArticle(env.DB, { locale: "en", title: "Hello World", bodyMarkdown: "x ".repeat(120) }, opts)).rejects.toBeInstanceOf(ApiError);
  });
  it("slug change records history", async () => {
    const { article } = await createArticle(env.DB, { locale: "en", title: "Hello World", bodyMarkdown: "x ".repeat(120), status: "published", publishedAt: "2025-01-01T00:00:00.000Z" }, opts);
    await patchArticle(env.DB, article.id, { slug: "new-slug" }, { locales: ["en", "vi"], expectedVersion: article.version, now: opts.now });
    const r = await resolveSlug(env.DB, "en", "hello-world");
    expect(r.kind).toBe("redirect");
  });
  it("upsert idempotent + version conflict", async () => {
    const { article } = await createArticle(env.DB, { locale: "en", title: "T", bodyMarkdown: "x ".repeat(120), id: "a1" }, opts);
    const u = await upsertArticle(env.DB, "a1", { locale: "en", title: "T2", bodyMarkdown: "x ".repeat(120) }, { locales: ["en", "vi"], expectedVersion: article.version });
    expect(u.created).toBe(false);
    await expect(upsertArticle(env.DB, "a1", { locale: "en", title: "T3", bodyMarkdown: "x ".repeat(120) }, { locales: ["en", "vi"], expectedVersion: article.version })).rejects.toBeInstanceOf(ApiError);
  });
  it("patch partial", async () => {
    const { article } = await createArticle(env.DB, { locale: "en", title: "T", bodyMarkdown: "x ".repeat(120) }, opts);
    const p = await patchArticle(env.DB, article.id, { title: "T2" }, { locales: ["en", "vi"], expectedVersion: article.version });
    expect(p.article.title).toBe("T2");
    expect(p.article.version).toBe(article.version + 1);
  });
  it("publish + unpublish + scheduled", async () => {
    const { article } = await createArticle(env.DB, { locale: "en", title: "T", bodyMarkdown: "x ".repeat(120) }, opts);
    const pub = await publishArticle(env.DB, article.id, { publishedAt: "2026-02-01T00:00:00.000Z" });
    expect(pub.article.status).toBe("published");
    expect(pub.article.publishedAt).toBe("2026-02-01T00:00:00.000Z");
    const unpub = await unpublishArticle(env.DB, article.id, { expectedVersion: pub.article.version });
    expect(unpub.status).toBe("draft");
  });
  it("delete soft then hard", async () => {
    const { article } = await createArticle(env.DB, { locale: "en", title: "T", bodyMarkdown: "x ".repeat(120) }, opts);
    await deleteArticle(env.DB, article.id, { hard: false, expectedVersion: article.version });
    const a = await getArticleById(env.DB, article.id);
    expect(a).toBeNull();
    // re-load including deleted
    const ad = await getArticleById(env.DB, article.id, { includeDeleted: true });
    expect(ad?.deletedAt).not.toBeNull();
    await deleteArticle(env.DB, article.id, { hard: true, expectedVersion: ad!.version });
    const r = await resolveSlug(env.DB, "en", ad!.slug);
    expect(r.kind).toBe("gone");
  });
  it("body too large 413", async () => {
    const big = "x".repeat(1_048_577);
    await expect(createArticle(env.DB, { locale: "en", title: "T", bodyMarkdown: big }, opts)).rejects.toBeInstanceOf(ApiError);
  });
  it("listArticles filtering + pagination", async () => {
    for (let i = 0; i < 5; i++) {
      await createArticle(env.DB, { locale: "en", title: `T${i}`, bodyMarkdown: "x ".repeat(120), tags: ["news"] }, opts);
    }
    const r1 = await listArticles(env.DB, { includeDrafts: true, locale: "en", limit: 2 });
    expect(r1.items).toHaveLength(2);
    expect(r1.nextCursor).not.toBeNull();
    const r2 = await listArticles(env.DB, { includeDrafts: true, locale: "en", limit: 2, cursor: r1.nextCursor! });
    expect(r2.items).toHaveLength(2);
    const filtered = await listArticles(env.DB, { includeDrafts: false, locale: "en", status: "published" });
    expect(filtered.items).toHaveLength(0);
    const byTag = await listArticles(env.DB, { includeDrafts: true, locale: "en", tag: "news" });
    expect(byTag.items).toHaveLength(5);
    const byQ = await listArticles(env.DB, { includeDrafts: true, locale: "en", q: "T1" });
    // title contains T1? titles T0..T4; "T1" matches T1 only (and T10 none)
    expect(byQ.items.length).toBeGreaterThanOrEqual(1);
  });

  it("submits all write statements for each logical write in one db.batch()", async () => {
    const batchSpy = vi.spyOn(env.DB, "batch");
    try {
      const created = await createArticle(env.DB, { locale: "en", title: "Batch Test", bodyMarkdown: "x ".repeat(120), tags: ["alpha", "beta"] }, opts);
      expect(batchSpy).toHaveBeenCalledTimes(1);
      expect(batchSpy.mock.calls[0]?.[0].length).toBeGreaterThanOrEqual(4); // article + 2 tags + article_media delete

      batchSpy.mockClear();
      const patched = await patchArticle(env.DB, created.article.id, { slug: "batch-test-v2", tags: ["gamma"] }, { locales: ["en", "vi"], expectedVersion: created.article.version, now: opts.now });
      expect(batchSpy).toHaveBeenCalledTimes(1);
      expect(batchSpy.mock.calls[0]?.[0].length).toBeGreaterThanOrEqual(5); // slug_history + article + delete tags + insert tag + article_media

      batchSpy.mockClear();
      const pub = await publishArticle(env.DB, created.article.id, { expectedVersion: patched.article.version, now: opts.now });
      expect(batchSpy).toHaveBeenCalledTimes(1);

      batchSpy.mockClear();
      const unpub = await unpublishArticle(env.DB, created.article.id, { expectedVersion: pub.article.version, now: opts.now });
      expect(batchSpy).toHaveBeenCalledTimes(1);

      batchSpy.mockClear();
      await deleteArticle(env.DB, created.article.id, { hard: false, expectedVersion: unpub.version, now: opts.now });
      expect(batchSpy).toHaveBeenCalledTimes(1);

      batchSpy.mockClear();
      const deletedRow = await getArticleById(env.DB, created.article.id, { includeDeleted: true });
      await deleteArticle(env.DB, created.article.id, { hard: true, expectedVersion: deletedRow!.version, now: opts.now });
      expect(batchSpy).toHaveBeenCalledTimes(1);
      expect(batchSpy.mock.calls[0]?.[0].length).toBeGreaterThanOrEqual(4); // tombstone current + tombstone former + article_media + delete article
      expect((await resolveSlug(env.DB, "en", "batch-test")).kind).toBe("gone");
      expect((await resolveSlug(env.DB, "en", "batch-test-v2")).kind).toBe("gone");
    } finally {
      batchSpy.mockRestore();
    }
  });
});
