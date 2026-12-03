import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { buildSeedSql } from "../scripts/build-seed";
import enMd from "../content/seed/welcome-to-your-agent-ready-blog.en.md?raw";
import viMd from "../content/seed/chao-mung-den-blog-san-sang-cho-agent.vi.md?raw";
import seedSql from "../migrations/0002_seed_sample_article.sql?raw";
import svg from "../public/images/sample-agent-ready.svg?raw";
import { renderMarkdown } from "../src/lib/markdown";

interface Row {
  id: string;
  locale: string;
  slug: string;
  body_markdown: string;
  translation_key: string;
  status: string;
  deleted_at: string | null;
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("seed sample article", () => {
  it("committed migration is in sync with content/seed (run `bun run seed:build`)", () => {
    expect(seedSql).toBe(buildSeedSql([enMd, viMd]));
  });

  it("seeds exactly one article in en + vi sharing one translation_key", async () => {
    const { results } = await env.DB.prepare("SELECT * FROM articles ORDER BY locale").all<Row>();
    expect(results.map((r) => r.locale)).toEqual(["en", "vi"]);
    expect(new Set(results.map((r) => r.translation_key)).size).toBe(1);
    expect(new Set(results.map((r) => r.slug)).size).toBe(2);
    for (const r of results) {
      expect(r.status).toBe("published");
      expect(r.deleted_at).toBeNull();
    }
    const tags = await env.DB.prepare("SELECT article_id, tag FROM article_tags ORDER BY article_id, tag").all();
    expect(tags.results.length).toBe(4);
    const media = await env.DB.prepare("SELECT COUNT(*) AS c FROM slug_history").first<{ c: number }>();
    expect(media?.c).toBe(0);
  });

  it("renders the seeded bodies with image alt, code block and an external link, no H1", async () => {
    const { results } = await env.DB.prepare("SELECT body_markdown FROM articles").all<Row>();
    for (const r of results) {
      const html = renderMarkdown(r.body_markdown);
      expect(html).not.toContain("<h1");
      expect(html).toMatch(/<img src="\/images\/sample-agent-ready\.svg" alt="[^"]+"/);
      expect(html).toContain("<pre><code");
      expect(html).toMatch(/<a href="https:\/\/developers\.cloudflare\.com\/workers\/" rel="noopener"/);
    }
  });

  it("sample image is small", () => {
    expect(svg.length).toBeLessThan(3 * 1024);
  });
});
