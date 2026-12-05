import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { getSiteConfig } from "../src/lib/i18n";
import { createArticle, getArticleById } from "../src/lib/content/service";
import { generateArticleCover, buildCoverPrompt, coverMood, coverHouseStyle, defaultCoverAlt, ogFollowsCover, COVER_PROMPT_MAX_LENGTH, COVER_HOUSE_STYLE } from "../src/lib/media/cover";
import type { CoverAiBinding } from "../src/lib/media/cover";

const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZxioAAAAASUVORK5CYII=";
const OTHER_PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGP4zwAE/wEHAAH/4iOeWQAAAABJRU5ErkJggg==";

function fakeAi(): CoverAiBinding & { run: any } {
  return {
    run: async () => ({ image: PNG_B64 }),
  };
}

let site: ReturnType<typeof getSiteConfig>;

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec("DELETE FROM article_media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles; DELETE FROM media;");
  const listed = await env.MEDIA.list();
  for (const obj of listed.objects) await env.MEDIA.delete(obj.key);
  site = getSiteConfig(env);
});

async function makeArticle(overrides: any = {}) {
  const { article } = await createArticle(env.DB, {
    locale: "en",
    title: "Hello World Title",
    bodyMarkdown: "word ".repeat(120),
    ...overrides,
  }, { locales: site.locales, siteUrl: site.url });
  return article;
}

describe("cover", () => {
  it("success sets coverMediaId and ogImageMediaId when empty, bumps version, clears cover_missing", async () => {
    const article = await makeArticle();
    const ai = fakeAi();
    const runSpy = ai.run;
    const aiWrap = { run: runSpy };
    const res = await generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai: aiWrap, site, userConfig: (await import("../src/site.config")).resolveSiteConfig(env) },
      { articleId: article.id },
    );
    expect(res.article.coverMediaId).toBe(res.media.id);
    expect(res.article.ogImageMediaId).toBe(res.media.id);
    expect(res.article.version).toBe(article.version + 1);
    expect(res.seoWarnings.some((w: any) => w.code === "cover_missing")).toBe(false);
    expect(res.deduplicated).toBe(false);
  });

  it("does not overwrite existing ogImageMediaId", async () => {
    const article = await makeArticle({ ogImageMediaId: "existing-og" });
    // set ogImageMediaId directly via patch? createArticle supports ogImageMediaId
    const ai = fakeAi();
    const res = await generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai, site, userConfig: (await import("../src/site.config")).resolveSiteConfig(env) },
      { articleId: article.id },
    );
    expect(res.article.ogImageMediaId).toBe("existing-og");
  });

  it("dedupe on identical bytes", async () => {
    const a1 = await makeArticle({ title: "A" });
    const ai = fakeAi();
    const uc = (await import("../src/site.config")).resolveSiteConfig(env);
    const r1 = await generateArticleCover({ db: env.DB, bucket: env.MEDIA, ai, site, userConfig: uc }, { articleId: a1.id });
    const a2 = await makeArticle({ title: "B" });
    const r2 = await generateArticleCover({ db: env.DB, bucket: env.MEDIA, ai, site, userConfig: uc }, { articleId: a2.id });
    expect(r2.deduplicated).toBe(true);
    expect(r2.media.id).toBe(r1.media.id);
    expect(r2.media.sha256).toBe(r1.media.sha256);
  });

  it("409 stale expectedVersion does not call ai.run", async () => {
    const article = await makeArticle();
    const ai = { run: async () => { throw new Error("should not be called"); } };
    await expect(generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai, site, userConfig: (await import("../src/site.config")).resolveSiteConfig(env) },
      { articleId: article.id, expectedVersion: article.version + 999 },
    )).rejects.toMatchObject({ status: 409, code: "version_conflict" });
  });

  it("503 ai_unavailable when ai absent", async () => {
    const article = await makeArticle();
    await expect(generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai: null, site, userConfig: (await import("../src/site.config")).resolveSiteConfig(env) },
      { articleId: article.id },
    )).rejects.toMatchObject({ status: 503, code: "ai_unavailable" });
  });

  it("503 ai_unavailable when ai.run throws", async () => {
    const article = await makeArticle();
    const ai = { run: async () => { throw new Error("boom"); } };
    await expect(generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai, site, userConfig: (await import("../src/site.config")).resolveSiteConfig(env) },
      { articleId: article.id },
    )).rejects.toMatchObject({ status: 503, code: "ai_unavailable" });
  });

  it("422 validation_failed when prompt too long or empty", async () => {
    const article = await makeArticle();
    const ai = fakeAi();
    const uc = (await import("../src/site.config")).resolveSiteConfig(env);
    await expect(generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai, site, userConfig: uc },
      { articleId: article.id, prompt: "x".repeat(COVER_PROMPT_MAX_LENGTH + 1) },
    )).rejects.toMatchObject({ status: 422, code: "validation_failed" });
    await expect(generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai, site, userConfig: uc },
      { articleId: article.id, prompt: "   " },
    )).rejects.toMatchObject({ status: 422, code: "validation_failed" });
  });

  it("custom prompt and alt override defaults while preserving house style guardrails", async () => {
    const article = await makeArticle();
    const ai = fakeAi();
    const uc = (await import("../src/site.config")).resolveSiteConfig(env);
    const res = await generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai, site, userConfig: uc },
      { articleId: article.id, prompt: "custom prompt", alt: "custom alt" },
    );
    expect(res.media.alt).toBe("custom alt");

    const customPrompt = buildCoverPrompt(article, { prompt: "custom prompt" });
    expect(customPrompt).toContain("custom prompt");
    expect(customPrompt.endsWith(COVER_HOUSE_STYLE)).toBe(true);
    expect(customPrompt.length).toBeLessThanOrEqual(COVER_PROMPT_MAX_LENGTH);
  });

  it("buildCoverPrompt keeps house style even with long context", () => {
    const p = buildCoverPrompt({ tags: ["tag".repeat(50)] }, {});
    expect(p.endsWith(COVER_HOUSE_STYLE)).toBe(true);
    expect(p.length).toBeLessThanOrEqual(COVER_PROMPT_MAX_LENGTH);
    const longCustom = buildCoverPrompt({ tags: [] }, { prompt: "x".repeat(COVER_PROMPT_MAX_LENGTH) });
    expect(longCustom.endsWith(COVER_HOUSE_STYLE)).toBe(true);
    expect(longCustom.length).toBeLessThanOrEqual(COVER_PROMPT_MAX_LENGTH);
  });

  it("default prompts never contain article text or words that make FLUX paint glyphs", () => {
    const samples = [
      { title: "Why teams rewrite their software in Rust now", description: "Memory safety, speed, tooling.", tags: ["rust", "performance"] },
      { title: "Vì sao người ta viết lại phần mềm bằng Rust?", description: "An toàn bộ nhớ và hiệu năng.", tags: ["rust", "hiệu năng"] },
      { title: "Running agents side by side", description: "Parallel agents in git worktrees.", tags: ["agents", "git"] },
      { title: "Untitled", description: "", tags: [] },
      { title: "Secure sandboxes", description: "Isolation for AI agents", tags: ["SecretProjectName"] },
    ];
    for (const sample of samples) {
      for (const theme of [undefined, "editorial", "minimal", "tech"] as const) {
        const prompt = buildCoverPrompt(sample, theme ? { theme } : {});
        expect(prompt.endsWith(theme ? coverHouseStyle(theme) : COVER_HOUSE_STYLE)).toBe(true);
        expect(prompt).not.toMatch(/\b(text|texts|letter|letters|word|words|logo|logos|typography|title|caption|watermark)\b/i);
        expect(prompt).not.toContain(sample.title);
        if (sample.description) expect(prompt).not.toContain(sample.description);
        for (const tag of sample.tags) expect(prompt.toLowerCase()).not.toContain(tag.toLowerCase());
      }
    }
    expect(coverMood(["Rust"])).toBe(coverMood(["performance"]));
    expect(coverMood(["agents"])).not.toBe(coverMood([]));
  });

  it("background mode stores the image without changing the article", async () => {
    const article = await makeArticle();
    const res = await generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai: fakeAi(), site },
      { articleId: article.id, mode: "background" },
    );
    expect(res.attached).toBe(false);
    expect(res.media.alt).toBe(`Abstract background for ${article.title}`);
    const after = await getArticleById(env.DB, article.id);
    expect(after?.coverMediaId ?? null).toBeNull();
    expect(after?.ogImageMediaId ?? null).toBeNull();
    expect(after?.version).toBe(article.version);

    await expect(
      generateArticleCover({ db: env.DB, bucket: env.MEDIA, ai: fakeAi(), site }, { articleId: article.id, mode: "poster" }),
    ).rejects.toMatchObject({ status: 422, code: "validation_failed" });
  });

  it("attach mode (default) reports attached: true", async () => {
    const article = await makeArticle();
    const res = await generateArticleCover({ db: env.DB, bucket: env.MEDIA, ai: fakeAi(), site }, { articleId: article.id });
    expect(res.attached).toBe(true);
  });

  it("replaces an OG image that was a copy of the previous cover, keeps a custom one", async () => {
    const article = await makeArticle();
    const first = await generateArticleCover({ db: env.DB, bucket: env.MEDIA, ai: fakeAi(), site }, { articleId: article.id });
    expect(first.article.ogImageMediaId).toBe(first.media.id);
    const second = await generateArticleCover(
      { db: env.DB, bucket: env.MEDIA, ai: { run: async () => ({ image: OTHER_PNG_B64 }) }, site },
      { articleId: article.id },
    );
    expect(second.media.id).not.toBe(first.media.id);
    expect(second.article.coverMediaId).toBe(second.media.id);
    expect(second.article.ogImageMediaId).toBe(second.media.id);

    expect(ogFollowsCover({ ogImageMediaId: null, coverMediaId: "a" })).toBe(true);
    expect(ogFollowsCover({ ogImageMediaId: "a", coverMediaId: "a" })).toBe(true);
    expect(ogFollowsCover({ ogImageMediaId: "custom", coverMediaId: "a" })).toBe(false);
  });

  it("defaultCoverAlt slices to 500", () => {
    expect(defaultCoverAlt("a".repeat(600)).length).toBe(500);
  });
});
