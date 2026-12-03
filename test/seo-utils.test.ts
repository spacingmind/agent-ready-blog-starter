import { describe, expect, it, vi } from "vitest";
import { getSiteConfig } from "../src/lib/i18n";
import type { Article } from "../src/lib/content/types";
import { serializeJsonLd, buildBlogPostingJsonLd, buildBreadcrumbListJsonLd, buildHomeJsonLd } from "../src/lib/jsonld";
import { pingIndexNow } from "../src/lib/agent/indexnow";
import {
  acceptsMarkdown,
  estimateMarkdownTokens,
  renderArticleMarkdown,
  renderBlogIndexMarkdown,
  markdownResponse,
  buildDiscoveryLinkHeaders,
} from "../src/lib/agent/markdown-response";
import { PUBLIC_CACHE_CONTROL, buildCacheKey, getDefaultCache } from "../src/lib/agent/cache";

const site = getSiteConfig({ SITE_NAME: "Blog", SITE_URL: "https://example.com", LOCALES: "en,vi", DEFAULT_LOCALE: "en" });

const article: Article = {
  id: "a1",
  translationKey: "k1",
  locale: "en",
  slug: "hello-world",
  title: "Hello World",
  description: "A description",
  bodyMarkdown: "Body text here.",
  coverMediaId: null,
  author: "Alice",
  seoTitle: "SEO Title",
  seoDescription: "SEO desc",
  focusKeyword: null,
  ogImageMediaId: null,
  noindex: false,
  status: "published",
  publishedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
  previewToken: "t",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  deletedAt: null,
  tags: ["astro", "seo"],
};

describe("jsonld_blogposting_fields", () => {
  it("serializes with escaped script breakouts", () => {
    const out = serializeJsonLd({ x: "</script>" });
    expect(out).not.toContain("</script>");
    expect(out).toContain("\\u003c");
  });

  it("builds BlogPosting with required fields", () => {
    const obj = buildBlogPostingJsonLd(site, article, { imageUrl: "https://example.com/img.png", authorUrl: "https://example.com/alice" }) as Record<string, unknown>;
    expect(obj["@type"]).toBe("BlogPosting");
    expect(obj.headline).toBe("SEO Title");
    expect(obj.description).toBe("SEO desc");
    expect(obj.image).toBe("https://example.com/img.png");
    expect((obj.author as any).name).toBe("Alice");
    expect((obj.publisher as any).name).toBe("Blog");
    expect(obj.datePublished).toBe(article.publishedAt);
    expect(obj.dateModified).toBe(article.updatedAt);
    expect(obj.inLanguage).toBe("en");
    expect(obj.keywords).toEqual(["astro", "seo"]);
    expect((obj.mainEntityOfPage as any)["@id"]).toContain("/en/blog/hello-world");
  });

  it("builds breadcrumb list", () => {
    const obj = buildBreadcrumbListJsonLd(site, [{ name: "Home", href: "/" }, { name: "Post" }]) as any;
    expect(obj["@type"]).toBe("BreadcrumbList");
    expect(obj.itemListElement).toHaveLength(2);
    expect(obj.itemListElement[0].position).toBe(1);
  });

  it("builds home jsonld array", () => {
    const arr = buildHomeJsonLd(site, "en");
    expect(Array.isArray(arr)).toBe(true);
    expect(arr).toHaveLength(2);
  });
});

describe("indexnow_ping_when_key_set", () => {
  it("no-op when key unset", async () => {
    const fetchFn = vi.fn();
    const res = await pingIndexNow({ siteUrl: site.url, urls: ["https://example.com/x"], fetchFn });
    expect(res).toEqual({ sent: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("no-op when urls empty", async () => {
    const fetchFn = vi.fn();
    const res = await pingIndexNow({ key: "k", siteUrl: site.url, urls: [], fetchFn });
    expect(res).toEqual({ sent: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("pings when key set", async () => {
    const fetchFn = vi.fn(async () => new Response("", { status: 200 }));
    const res = await pingIndexNow({ key: "k", siteUrl: site.url, urls: ["https://example.com/x"], fetchFn });
    expect(res).toEqual({ sent: true, status: 200 });
    expect(fetchFn).toHaveBeenCalled();
    const call = fetchFn.mock.calls[0] as any;
    const url = call[0];
    const init = call[1];
    expect(url).toBe("https://api.indexnow.org/indexnow");
    expect(init.method).toBe("POST");
  });

  it("catches errors gracefully", async () => {
    const fetchFn = vi.fn(async () => { throw new Error("boom"); });
    const res = await pingIndexNow({ key: "k", siteUrl: site.url, urls: ["https://example.com/x"], fetchFn });
    expect(res).toEqual({ sent: false });
  });
});

describe("acceptsMarkdown", () => {
  it("false for null", () => {
    expect(acceptsMarkdown(null)).toBe(false);
  });
  it("false for */* alone", () => {
    expect(acceptsMarkdown("*/*")).toBe(false);
  });
  it("true when explicit and priority >= html", () => {
    expect(acceptsMarkdown("text/markdown")).toBe(true);
    expect(acceptsMarkdown("text/markdown, text/html")).toBe(true);
    expect(acceptsMarkdown("text/markdown;q=0.5, text/html;q=0.5")).toBe(true);
  });
  it("false when lower priority than html", () => {
    expect(acceptsMarkdown("text/markdown;q=0.5, text/html;q=0.8")).toBe(false);
  });
  it("false when q=0", () => {
    expect(acceptsMarkdown("text/markdown;q=0")).toBe(false);
  });
});

describe("renderArticleMarkdown", () => {
  it("includes frontmatter and title and body", () => {
    const md = renderArticleMarkdown(site, article);
    expect(md.startsWith("---\n")).toBe(true);
    expect(md).toContain('title: "Hello World"');
    expect(md).toContain("# Hello World");
    expect(md).toContain("Body text here.");
  });
});

describe("markdownResponse", () => {
  it("sets Vary and x-markdown-tokens", () => {
    const res = markdownResponse("hello world");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("Vary")).toBe("Accept");
    expect(res.headers.get("x-markdown-tokens")).toBe(String(estimateMarkdownTokens("hello world")));
  });
  it("merges extra headers", () => {
    const res = markdownResponse("hi", { "X-Foo": "bar" });
    expect(res.headers.get("X-Foo")).toBe("bar");
  });
});

describe("buildDiscoveryLinkHeaders", () => {
  it("includes all rels", () => {
    const h = buildDiscoveryLinkHeaders(site);
    expect(h).toContain('rel="api-catalog"');
    expect(h).toContain('rel="describedby"');
    expect(h).toContain('rel="server-card"');
    expect(h).toContain('rel="service-desc"');
  });
  it("includes alternate when provided", () => {
    const h = buildDiscoveryLinkHeaders(site, { markdownAlternate: "https://example.com/x.md" });
    expect(h).toContain('rel="alternate"');
    expect(h).toContain('type="text/markdown"');
    expect(h).toContain("https://example.com/x.md");
  });
});

describe("cache helpers", () => {
  it("PUBLIC_CACHE_CONTROL defined", () => {
    expect(PUBLIC_CACHE_CONTROL).toContain("max-age=60");
  });
  it("buildCacheKey varies by variant", () => {
    const r = new Request("https://example.com/x");
    const a = buildCacheKey(r, "html");
    const b = buildCacheKey(r, "markdown");
    expect(a.url).not.toBe(b.url);
    expect(a.url).toContain("__format=html");
    expect(b.url).toContain("__format=markdown");
  });
  it("getDefaultCache may be null in test env", () => {
    // just ensure callable
    const c = getDefaultCache();
    expect(c === null || typeof c?.match === "function").toBe(true);
  });
});

describe("renderBlogIndexMarkdown", () => {
  it("renders list", () => {
    const md = renderBlogIndexMarkdown(site, "en", [article]);
    expect(md).toContain("# Blog — Blog");
    expect(md).toContain("Hello World");
  });
});
