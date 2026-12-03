import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { getPublishedBySlug, listPublished, resolveSlug } from "../src/lib/content/service";

const NOW = "2026-01-01T00:00:00.000Z";
async function insert(id: string, slug: string, status: string, publishedAt: string | null, deletedAt: string | null = null) {
  await env.DB.prepare(
    `INSERT INTO articles (id, translation_key, locale, slug, title, body_markdown, status, published_at, preview_token, created_at, updated_at, deleted_at)
     VALUES (?1, ?1, 'en', ?2, 'T', 'b', ?3, ?4, 'tok-' || ?1, ?5, ?5, ?6)`,
  )
    .bind(id, slug, status, publishedAt, NOW, deletedAt)
    .run();
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec("DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles;");
});

describe("content service (public visibility)", () => {
  it("draft, scheduled and soft-deleted articles are not public", async () => {
    await insert("a1", "live", "published", "2025-01-01T00:00:00.000Z");
    await insert("a2", "draft", "draft", null);
    await insert("a3", "later", "published", "2999-01-01T00:00:00.000Z");
    await insert("a4", "gone-soft", "published", "2025-01-01T00:00:00.000Z", NOW);
    const list = await listPublished(env.DB, { locale: "en" });
    expect(list.map((a) => a.slug)).toEqual(["live"]);
    expect(await getPublishedBySlug(env.DB, "en", "draft")).toBeNull();
  });

  it("resolveSlug: 301 from history, 410 for tombstones, 404 otherwise", async () => {
    await insert("a1", "new-slug", "published", "2025-01-01T00:00:00.000Z");
    await env.DB.exec(
      `INSERT INTO slug_history (locale, slug, article_id, created_at) VALUES ('en','old-slug','a1','${NOW}'), ('en','deleted-slug',NULL,'${NOW}')`,
    );
    expect(await resolveSlug(env.DB, "en", "new-slug")).toMatchObject({ kind: "article" });
    expect(await resolveSlug(env.DB, "en", "old-slug")).toEqual({ kind: "redirect", slug: "new-slug" });
    expect(await resolveSlug(env.DB, "en", "deleted-slug")).toEqual({ kind: "gone" });
    expect(await resolveSlug(env.DB, "en", "nope")).toEqual({ kind: "missing" });
  });
});
