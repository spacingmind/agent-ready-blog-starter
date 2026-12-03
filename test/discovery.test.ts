import { describe, expect, it } from "vitest";
import {
  buildAgentSkillsIndex,
  buildAiCatalog,
  buildApiCatalog,
  buildAtomXml,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildReadThisBlogSkillMd,
  buildRobotsTxt,
  buildRssXml,
  buildSitemapXml,
} from "../src/lib/agent/discovery";
import type { Article } from "../src/lib/content/types";
import type { SiteConfig } from "../src/lib/i18n";

const site: SiteConfig = {
  name: "Test Blog",
  url: "https://example.com",
  locales: ["en", "vi"],
  defaultLocale: "en",
};

function makeArticle(overrides: Partial<Article> = {}): Article {
  return {
    id: "a1",
    translationKey: "tk1",
    locale: "en",
    slug: "hello-world",
    title: "Hello World",
    description: "A description",
    bodyMarkdown: "# Hello\n\nBody text.",
    coverMediaId: null,
    author: "Author Name",
    seoTitle: null,
    seoDescription: null,
    focusKeyword: null,
    ogImageMediaId: null,
    noindex: false,
    status: "published",
    publishedAt: "2025-01-01T00:00:00.000Z",
    version: 1,
    previewToken: "tok",
    createdAt: "2025-01-01T00:00:00.000Z",
    updatedAt: "2025-01-02T00:00:00.000Z",
    deletedAt: null,
    tags: ["news", "tech"],
    ...overrides,
  };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("buildRobotsTxt", () => {
  it("includes defaults, disallows, AI bots, and sitemap", () => {
    const txt = buildRobotsTxt(site);
    expect(txt).toContain("User-agent: *");
    expect(txt).toContain('Content-Signal: search=yes, ai-train=yes, ai-input=yes');
    expect(txt).toContain("Allow: /");
    expect(txt).toContain("Disallow: /api/");
    expect(txt).toContain("Disallow: /preview/");
    expect(txt).toContain("Sitemap: https://example.com/sitemap.xml");
    for (const bot of ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "CCBot", "Applebot-Extended"]) {
      expect(txt).toContain(`User-agent: ${bot}`);
    }
    // default allow
    expect(txt).toMatch(/User-agent: GPTBot\nAllow: \//);
  });

  it("honors aiBotsPolicy disallow and custom contentSignal", () => {
    const txt = buildRobotsTxt(site, {
      contentSignal: "search=yes, ai-train=no",
      aiBotsPolicy: "disallow",
    });
    expect(txt).toContain("Content-Signal: search=yes, ai-train=no");
    expect(txt).toMatch(/User-agent: GPTBot\nDisallow: \//);
    expect(txt).toMatch(/User-agent: CCBot\nDisallow: \//);
    expect(txt).not.toMatch(/User-agent: GPTBot\nAllow: \//);
  });
});

describe("buildSitemapXml", () => {
  it("emits valid sitemap with namespaces, lastmod, alternates, x-default, image, and escaping", () => {
    const xml = buildSitemapXml(site, [
      {
        loc: "https://example.com/en/blog/hello?a=1&b=2",
        lastmod: "2025-01-02T00:00:00.000Z",
        alternates: [
          { locale: "en", href: "https://example.com/en/blog/hello?a=1&b=2" },
          { locale: "vi", href: "https://example.com/vi/blog/xin-chao" },
          { locale: "x-default", href: "https://example.com/en/blog/hello?a=1&b=2" },
        ],
        image: { loc: "https://example.com/media/img.jpg", title: 'A "cover" & <image>' },
      },
    ]);

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain("<loc>https://example.com/en/blog/hello?a=1&amp;b=2</loc>");
    expect(xml).toContain("<lastmod>2025-01-02T00:00:00.000Z</lastmod>");
    expect(xml).toContain('rel="alternate" hreflang="en" href="https://example.com/en/blog/hello?a=1&amp;b=2"');
    expect(xml).toContain('rel="alternate" hreflang="x-default"');
    expect(xml).toContain("<image:image>");
    expect(xml).toContain("<image:loc>https://example.com/media/img.jpg</image:loc>");
    expect(xml).toContain("<image:title>A &quot;cover&quot; &amp; &lt;image&gt;</image:title>");
    expect(xml).toContain("</image:image>");
    expect(xml).toContain("</urlset>");
  });
});

describe("buildRssXml", () => {
  it("builds valid RSS with channel, self link, language, items, and escaping", () => {
    const article = makeArticle({ title: 'Hello & <World>', description: 'A "desc"', tags: ["news", "a<b"] });
    const xml = buildRssXml(site, "en", [article]);
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(xml).toContain("<channel>");
    expect(xml).toContain(`<title>${site.name}</title>`);
    expect(xml).toContain('<atom:link href="https://example.com/en/rss.xml" rel="self" type="application/rss+xml" />');
    expect(xml).toContain("<language>en</language>");
    expect(xml).toContain("<item>");
    expect(xml).toContain("<title>Hello &amp; &lt;World&gt;</title>");
    expect(xml).toContain("<link>https://example.com/en/blog/hello-world</link>");
    expect(xml).toContain("<guid>https://example.com/en/blog/hello-world</guid>");
    expect(xml).toContain("<pubDate>");
    expect(xml).toContain("<description>A &quot;desc&quot;</description>");
    expect(xml).toContain("<category>news</category>");
    expect(xml).toContain("<category>a&lt;b</category>");
    expect(xml).toContain("</rss>");
  });

  it("filters by the locale argument (only renders provided articles)", () => {
    const en = makeArticle({ id: "1", locale: "en", slug: "en-post", title: "EN" });
    const xml = buildRssXml(site, "en", [en]);
    expect(xml).toContain("EN");
    expect(xml).not.toContain("VI-only");
  });
});

describe("buildAtomXml", () => {
  it("builds valid Atom feed with required elements and escaping", () => {
    const article = makeArticle({ title: "Fish & Chips", author: "A & B" });
    const xml = buildAtomXml(site, "en", [article]);
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">');
    expect(xml).toContain('<link rel="self" href="https://example.com/en/atom.xml" type="application/atom+xml" />');
    expect(xml).toContain('<link rel="alternate" href="https://example.com/en/blog" />');
    expect(xml).toContain("<updated>");
    expect(xml).toContain("<entry>");
    expect(xml).toContain("<id>https://example.com/en/blog/hello-world</id>");
    expect(xml).toContain("<title>Fish &amp; Chips</title>");
    expect(xml).toContain('<link rel="alternate" href="https://example.com/en/blog/hello-world" />');
    expect(xml).toContain("<published>2025-01-01T00:00:00.000Z</published>");
    expect(xml).toContain("<summary>");
    expect(xml).toContain("<author><name>A &amp; B</name></author>".replace("><", ">\n      <") ? "<name>A &amp; B</name>" : "");
    expect(xml).toContain("<name>A &amp; B</name>");
    expect(xml).toContain("</feed>");
  });

  it("uses per-locale feed links", () => {
    const xml = buildAtomXml(site, "vi", [makeArticle({ locale: "vi", slug: "xin-chao" })]);
    expect(xml).toContain('xml:lang="vi"');
    expect(xml).toContain('href="https://example.com/vi/atom.xml"');
    expect(xml).toContain("https://example.com/vi/blog/xin-chao");
  });
});

describe("buildLlmsTxt", () => {
  it("includes discovery links, per-locale sections, html and md links, and excerpts", () => {
    const en = makeArticle({ id: "1", locale: "en", slug: "hello-world", title: "Hello World", description: "Desc" });
    const vi = makeArticle({ id: "2", locale: "vi", slug: "xin-chao", title: "Xin chao", description: "Mo ta" });
    const txt = buildLlmsTxt(site, { en: [en], vi: [vi] });
    expect(txt).toContain("# Test Blog");
    expect(txt).toContain("/sitemap.xml");
    expect(txt).toContain("/mcp");
    expect(txt).toContain("/.well-known/mcp/server-card.json");
    expect(txt).toContain("/.well-known/ai-catalog.json");
    expect(txt).toContain("/.well-known/api-catalog");
    expect(txt).toContain("/.well-known/agent-skills/index.json");
    expect(txt).toContain("/api/v1/openapi.json");
    expect(txt).toContain("/llms-full.txt");
    expect(txt).toContain("## en");
    expect(txt).toContain("## vi");
    expect(txt).toContain("[Hello World](https://example.com/en/blog/hello-world)");
    expect(txt).toContain("[markdown](https://example.com/en/blog/hello-world.md)");
    expect(txt).toContain("Desc");
    expect(txt).toContain("[Xin chao](https://example.com/vi/blog/xin-chao)");
  });

  it("has no draft leakage when only published articles are provided", () => {
    const published = makeArticle({ title: "Published Post" });
    const txt = buildLlmsTxt(site, { en: [published], vi: [] });
    expect(txt).toContain("Published Post");
    expect(txt).not.toContain("Draft Post");
  });
});

describe("buildLlmsFullTxt", () => {
  it("includes per-locale full bodies with metadata and no draft leakage", () => {
    const article = makeArticle({
      title: "Full Post",
      bodyMarkdown: "# Heading\n\nFull body.",
      tags: ["a", "b"],
    });
    const txt = buildLlmsFullTxt(site, { en: [article], vi: [] });
    expect(txt).toContain("## en");
    expect(txt).toContain("### Full Post");
    expect(txt).toContain("URL: https://example.com/en/blog/hello-world");
    expect(txt).toContain("Published: 2025-01-01T00:00:00.000Z");
    expect(txt).toContain("Updated: 2025-01-02T00:00:00.000Z");
    expect(txt).toContain("Tags: a, b");
    expect(txt).toContain("# Heading\n\nFull body.");
    expect(txt).not.toContain("Draft Post");
  });
});

describe("buildAiCatalog", () => {
  it("includes required fields and endpoints", () => {
    const catalog = buildAiCatalog(site);
    expect(catalog.name).toBe("Test Blog");
    expect(catalog.url).toBe("https://example.com");
    expect(catalog.locales).toEqual(["en", "vi"]);
    expect(catalog.default_locale).toBe("en");
    const endpoints = catalog.endpoints as Record<string, unknown>;
    expect(endpoints.llms_txt).toBe("https://example.com/llms.txt");
    expect(endpoints.llms_full_txt).toBe("https://example.com/llms-full.txt");
    expect(endpoints.sitemap).toBe("https://example.com/sitemap.xml");
    expect(endpoints.robots).toBe("https://example.com/robots.txt");
    expect(endpoints.mcp).toBe("https://example.com/mcp");
    expect(endpoints.mcp_server_card).toBe("https://example.com/.well-known/mcp/server-card.json");
    expect(endpoints.api_catalog).toBe("https://example.com/.well-known/api-catalog");
    expect(endpoints.openapi).toBe("https://example.com/api/v1/openapi.json");
    expect(endpoints.agent_skills).toBe("https://example.com/.well-known/agent-skills/index.json");
    const feeds = endpoints.feeds as Record<string, { rss: string; atom: string }>;
    expect(feeds.en!.rss).toBe("https://example.com/en/rss.xml");
    expect(feeds.en!.atom).toBe("https://example.com/en/atom.xml");
    expect(feeds.vi!.rss).toBe("https://example.com/vi/rss.xml");
  });
});

describe("buildApiCatalog", () => {
  it("returns RFC 9727 linkset shape", () => {
    const catalog = buildApiCatalog(site);
    const linkset = catalog.linkset as Array<Record<string, unknown>>;
    expect(Array.isArray(linkset)).toBe(true);
    expect(linkset[0]?.anchor).toBe("https://example.com/api/v1");
    expect(linkset[0]?.["service-desc"]).toEqual([
      { href: "https://example.com/api/v1/openapi.json", type: "application/openapi+json" },
    ]);
    expect(linkset[0]?.status).toEqual([{ href: "https://example.com/api/v1/site" }]);
    expect(linkset[1]?.anchor).toBe("https://example.com/mcp");
    expect(linkset[1]?.["service-doc"]).toEqual([
      { href: "https://example.com/.well-known/mcp/server-card.json", type: "application/json" },
    ]);
  });
});

describe("buildReadThisBlogSkillMd and buildAgentSkillsIndex", () => {
  it("has frontmatter and agent reading instructions", () => {
    const md = buildReadThisBlogSkillMd(site);
    expect(md).toContain("---");
    expect(md).toContain("name: read-this-blog");
    expect(md).toContain("description:");
    expect(md).toContain("Accept: text/markdown");
    expect(md).toContain(".md");
    expect(md).toContain("llms.txt");
    expect(md).toContain("/mcp");
    expect(md).toContain("list_posts");
    expect(md).toContain("get_post");
    expect(md).toContain("search_posts");
  });

  it("buildAgentSkillsIndex has correct schema and sha256 digest matching skill md", async () => {
    const md = buildReadThisBlogSkillMd(site);
    const expectedDigest = `sha256:${await sha256Hex(md)}`;
    const index = await buildAgentSkillsIndex(site);
    expect(index.$schema).toBe("https://agentskills.io/schemas/index.v0.2.0.json");
    const skills = index.skills as Array<Record<string, unknown>>;
    expect(skills).toHaveLength(1);
    expect(skills[0]?.name).toBe("read-this-blog");
    expect(skills[0]?.type).toBe("skill-md");
    expect(skills[0]?.url).toBe("https://example.com/.well-known/agent-skills/read-this-blog/SKILL.md");
    expect(skills[0]?.digest).toBe(expectedDigest);
  });
});
