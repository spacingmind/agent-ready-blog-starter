import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import lhciConfig from "../lighthouserc.json";

const worker = (exports as typeof exports & { default: Fetcher }).default;
const BOOTSTRAP_KEY = "test-bootstrap-key";

async function req(path: string, init?: RequestInit) {
  return worker.fetch(`https://example.com${path}`, init);
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  // Seed a draft, a scheduled post, a soft-deleted post, and a noindex published post alongside the seed article
  const now = "2026-01-01T00:00:00.000Z";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR REPLACE INTO articles (id, translation_key, locale, slug, title, description, body_markdown, status, published_at, version, preview_token, created_at, updated_at, deleted_at, noindex)
       VALUES ('ar-draft', 'ar-draft', 'en', 'secret-draft', 'Secret Draft', 'Draft desc', '## Secret draft body', 'draft', NULL, 1, 'tok-ar-draft', ?1, ?1, NULL, 0)`,
    ).bind(now),
    env.DB.prepare(
      `INSERT OR REPLACE INTO articles (id, translation_key, locale, slug, title, description, body_markdown, status, published_at, version, preview_token, created_at, updated_at, deleted_at, noindex)
       VALUES ('ar-sched', 'ar-sched', 'en', 'future-scheduled', 'Future Scheduled', 'Sched desc', '## Future body', 'published', '2999-01-01T00:00:00.000Z', 1, 'tok-ar-sched', ?1, ?1, NULL, 0)`,
    ).bind(now),
    env.DB.prepare(
      `INSERT OR REPLACE INTO articles (id, translation_key, locale, slug, title, description, body_markdown, status, published_at, version, preview_token, created_at, updated_at, deleted_at, noindex)
       VALUES ('ar-del', 'ar-del', 'en', 'soft-deleted', 'Soft Deleted', 'Del desc', '## Deleted body', 'published', '2025-01-01T00:00:00.000Z', 1, 'tok-ar-del', ?1, ?1, ?1, 0)`,
    ).bind(now),
    env.DB.prepare(
      `INSERT OR REPLACE INTO articles (id, translation_key, locale, slug, title, description, body_markdown, status, published_at, version, preview_token, created_at, updated_at, deleted_at, noindex)
       VALUES ('ar-noindex', 'ar-noindex', 'en', 'hidden-noindex', 'Hidden Noindex', 'Noindex desc', '## Hidden noindex body', 'published', '2025-01-01T00:00:00.000Z', 1, 'tok-ar-noindex', ?1, ?1, NULL, 1)`,
    ).bind(now),
  ]);
});

describe("Agent-readiness & Classic SEO checklist (built Worker)", () => {
  it("robots_content_signal", async () => {
    const res = await req("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const txt = await res.text();
    expect(txt).toContain("Content-Signal:");
    expect(txt).toContain("User-agent: GPTBot");
    expect(txt).toContain("User-agent: ClaudeBot");
    expect(txt).toContain("Disallow: /api/");
    expect(txt).toContain("Disallow: /preview/");
    expect(txt).toContain("Sitemap: https://example.com/sitemap.xml");
  });

  it("sitemap_lastmod_and_alternates & excludes drafts/scheduled/deleted/noindex", async () => {
    const res = await req("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/xml");
    const xml = await res.text();
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain("<lastmod>");
    expect(xml).toContain("/en/blog/welcome-to-your-agent-ready-blog");
    expect(xml).toContain("/vi/blog/chao-mung-den-blog-san-sang-cho-agent");
    expect(xml).toContain('hreflang="vi"');
    expect(xml).toContain('hreflang="x-default"');
    expect(xml).toContain("<image:image>");
    for (const hidden of ["secret-draft", "future-scheduled", "soft-deleted", "hidden-noindex"]) {
      expect(xml, `sitemap leaked ${hidden}`).not.toContain(hidden);
    }
  });

  it("draft_not_public & noindex excluded across RSS, Atom, llms.txt, llms-full.txt", async () => {
    const surfaces = [
      { path: "/en/rss.xml", type: "application/rss+xml" },
      { path: "/vi/rss.xml", type: "application/rss+xml" },
      { path: "/en/atom.xml", type: "application/atom+xml" },
      { path: "/vi/atom.xml", type: "application/atom+xml" },
      { path: "/llms.txt", type: "text/plain" },
      { path: "/llms-full.txt", type: "text/markdown" },
    ];
    for (const s of surfaces) {
      const res = await req(s.path);
      expect(res.status, s.path).toBe(200);
      expect(res.headers.get("content-type"), s.path).toContain(s.type);
      const body = await res.text();
      for (const hidden of ["secret-draft", "future-scheduled", "soft-deleted", "hidden-noindex"]) {
        expect(body, `${s.path} leaked ${hidden}`).not.toContain(hidden);
      }
    }
    const llms = await (await req("/llms.txt")).text();
    expect(llms).toContain("/en/blog/welcome-to-your-agent-ready-blog");
    expect(llms).toContain("/vi/blog/chao-mung-den-blog-san-sang-cho-agent");
  });

  it("markdown_negotiation_vary_header & .md URLs & draft hiding", async () => {
    const htmlRes = await req("/en/blog/welcome-to-your-agent-ready-blog", {
      headers: { Accept: "text/html" },
    });
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    expect(htmlRes.headers.get("vary")).toContain("Accept");
    expect(htmlRes.headers.get("set-cookie")).toBeNull();
    expect(htmlRes.headers.get("cache-control")).toContain("public");

    const mdNeg = await req("/en/blog/welcome-to-your-agent-ready-blog", {
      headers: { Accept: "text/markdown" },
    });
    expect(mdNeg.status).toBe(200);
    expect(mdNeg.headers.get("content-type")).toContain("text/markdown");
    expect(mdNeg.headers.get("vary")).toContain("Accept");
    expect(Number(mdNeg.headers.get("x-markdown-tokens"))).toBeGreaterThan(0);
    const mdText = await mdNeg.text();
    expect(mdText).toContain("# Welcome to your agent-ready blog");

    const mdExt = await req("/en/blog/welcome-to-your-agent-ready-blog.md");
    expect(mdExt.status).toBe(200);
    expect(mdExt.headers.get("content-type")).toContain("text/markdown");

    // Drafts and noindex posts never exposed via markdown negotiation or .md URL
    expect((await req("/en/blog/secret-draft", { headers: { Accept: "text/markdown" } })).status).toBe(404);
    expect((await req("/en/blog/secret-draft.md")).status).toBe(404);
    expect((await req("/en/blog/hidden-noindex", { headers: { Accept: "text/markdown" } })).status).toBe(404);
    expect((await req("/en/blog/hidden-noindex.md")).status).toBe(404);
    const mdIndex = await (await req("/en/blog", { headers: { Accept: "text/markdown" } })).text();
    expect(mdIndex).not.toContain("secret-draft");
    expect(mdIndex).not.toContain("hidden-noindex");
  });

  it("link_headers_present", async () => {
    const res = await req("/en/blog/welcome-to-your-agent-ready-blog");
    const link = res.headers.get("link") ?? "";
    expect(link).toContain('rel="api-catalog"');
    expect(link).toContain("/.well-known/api-catalog");
    expect(link).toContain('rel="describedby"');
    expect(link).toContain("/llms.txt");
    expect(link).toContain('rel="server-card"');
    expect(link).toContain('rel="service-desc"');
    expect(link).toContain('rel="alternate"; type="text/markdown"');
  });

  it("api_catalog_linkset, ai-catalog, and agent-skills index", async () => {
    const cat = await req("/.well-known/api-catalog");
    expect(cat.status).toBe(200);
    expect(cat.headers.get("content-type")).toContain("application/linkset+json");
    const catJson = (await cat.json()) as { linkset: Array<{ anchor: string }> };
    expect(Array.isArray(catJson.linkset)).toBe(true);
    expect(catJson.linkset.length).toBeGreaterThanOrEqual(2);

    const ai = await req("/.well-known/ai-catalog.json");
    expect(ai.status).toBe(200);
    const aiJson = (await ai.json()) as { endpoints: Record<string, unknown> };
    expect(aiJson.endpoints.mcp).toBeDefined();
    expect(aiJson.endpoints.llms_txt).toBeDefined();

    const idx = await req("/.well-known/agent-skills/index.json");
    expect(idx.status).toBe(200);
    const idxJson = (await idx.json()) as { skills: Array<{ name: string; url: string; digest: string }> };
    const skill = idxJson.skills.find((s) => s.name === "read-this-blog");
    expect(skill).toBeDefined();
    expect(skill?.digest).toMatch(/^sha256:[a-f0-9]{64}$/);

    const skillMd = await req("/.well-known/agent-skills/read-this-blog/SKILL.md");
    expect(skillMd.status).toBe(200);
    expect(await skillMd.text()).toContain("name: read-this-blog");
  });

  it("mcp_tools_and_server_card & admin MCP auth", async () => {
    const cardRes = await req("/.well-known/mcp/server-card.json");
    expect(cardRes.status).toBe(200);
    const card = (await cardRes.json()) as { tools: Array<{ name: string }>; endpoint: string };
    expect(card.endpoint).toContain("/mcp");
    expect(card.tools.map((t) => t.name)).toEqual(["list_posts", "get_post", "search_posts"]);

    const rpc = (path: string, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
      req(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });

    const listRes = await rpc("/mcp", "tools/list");
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((t) => t.name)).toEqual(["list_posts", "get_post", "search_posts"]);

    // Draft and noindex posts never appear in public MCP
    const draftCall = await rpc("/mcp", "tools/call", {
      name: "get_post",
      arguments: { locale: "en", slug: "secret-draft" },
    });
    const draftJson = (await draftCall.json()) as { result: { isError?: boolean } };
    expect(draftJson.result.isError).toBe(true);

    const noindexCall = await rpc("/mcp", "tools/call", {
      name: "get_post",
      arguments: { locale: "en", slug: "hidden-noindex" },
    });
    expect(((await noindexCall.json()) as { result: { isError?: boolean } }).result.isError).toBe(true);

    const searchNoindex = await rpc("/mcp", "tools/call", {
      name: "search_posts",
      arguments: { query: "Hidden Noindex", locale: "en" },
    });
    const searchJson = (await searchNoindex.json()) as { result: { content: Array<{ text: string }> } };
    expect(JSON.parse(searchJson.result.content[0]!.text)).toHaveLength(0);

    // Admin MCP rejects missing key with 401 and accepts valid key
    expect((await rpc("/mcp/admin", "tools/list")).status).toBe(401);
    const adminList = await rpc("/mcp/admin", "tools/list", {}, { Authorization: `Bearer ${BOOTSTRAP_KEY}` });
    expect(adminList.status).toBe(200);
    const adminJson = (await adminList.json()) as { result: { tools: Array<{ name: string }> } };
    expect(adminJson.result.tools.map((t) => t.name)).toContain("publish_article");
  });

  it("jsonld_blogposting_fields & Organization/WebSite on home", async () => {
    const postHtml = await (await req("/en/blog/welcome-to-your-agent-ready-blog")).text();
    const scripts = [...postHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
      JSON.parse(m[1]!),
    );
    const blogPosting = scripts.find((s) => s["@type"] === "BlogPosting");
    expect(blogPosting).toBeDefined();
    expect(blogPosting.headline).toBeTruthy();
    expect(blogPosting.datePublished).toBeTruthy();
    expect(blogPosting.dateModified).toBeTruthy();
    expect(blogPosting.inLanguage).toBe("en");
    expect(blogPosting.author?.["@type"]).toBe("Person");
    expect(blogPosting.publisher?.["@type"]).toBe("Organization");
    expect(scripts.some((s) => s["@type"] === "BreadcrumbList")).toBe(true);

    const homeHtml = await (await req("/en/blog")).text();
    const homeScripts = [...homeHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
      JSON.parse(m[1]!),
    );
    expect(homeScripts.some((s) => s["@type"] === "Organization")).toBe(true);
    expect(homeScripts.some((s) => s["@type"] === "WebSite")).toBe(true);
  });

  it("webmcp_tools_registered", async () => {
    const html = await (await req("/en/blog")).text();
    expect(html).toContain('<script src="/webmcp.js" defer></script>');

    const jsRes = await req("/webmcp.js");
    expect(jsRes.status).toBe(200);
    const js = await jsRes.text();
    const registered: string[] = [];
    const fn = new Function("navigator", js);
    fn({
      modelContext: {
        registerTool: (tool: { name: string }) => registered.push(tool.name),
      },
    });
    expect(registered).toEqual(["list_posts", "get_post", "search_posts"]);
  });

  it("indexnow key file served when INDEXNOW_KEY is configured", async () => {
    const res = await req("/test-indexnow-key.txt");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("test-indexnow-key");
  });

  it("site_url_falls_back_to_request_origin_when_placeholder", async () => {
    const fetchOrigin = (path: string, init?: RequestInit) =>
      worker.fetch(`https://my-blog.workers.dev${path}`, init);

    const blogHtml = await (await fetchOrigin("/en/blog")).text();
    expect(blogHtml).toContain("https://my-blog.workers.dev");
    expect(blogHtml).not.toContain("https://example.com");

    const robotsTxt = await (await fetchOrigin("/robots.txt")).text();
    expect(robotsTxt).toContain("Sitemap: https://my-blog.workers.dev/sitemap.xml");
    expect(robotsTxt).not.toContain("https://example.com");

    const sitemapXml = await (await fetchOrigin("/sitemap.xml")).text();
    expect(sitemapXml).toContain("https://my-blog.workers.dev");
    expect(sitemapXml).not.toContain("https://example.com");

    const siteRes = await fetchOrigin("/api/v1/site", {
      headers: { Authorization: `Bearer ${BOOTSTRAP_KEY}` },
    });
    const siteJson = (await siteRes.json()) as { url: string; links: { style: string; rules: string } };
    expect(siteJson.url).toBe("https://my-blog.workers.dev");
    expect(siteJson.links.style).toBe("https://my-blog.workers.dev/content/STYLE.md");
    expect(siteJson.links.rules).toBe("https://my-blog.workers.dev/content/RULES.md");

    const styleRes = await worker.fetch(siteJson.links.style);
    expect(styleRes.status).toBe(200);
    expect(styleRes.headers.get("content-type")).toContain("text/markdown");

    const rulesRes = await worker.fetch(siteJson.links.rules);
    expect(rulesRes.status).toBe(200);
    expect(rulesRes.headers.get("content-type")).toContain("text/markdown");
  });

  it("lighthouse_ci_thresholds configured in lighthouserc.json", () => {
    const assertions = lhciConfig.ci.assert.assertions as unknown as Record<string, [string, { minScore: number }]>;
    expect(assertions["categories:seo"]?.[1].minScore).toBeGreaterThanOrEqual(0.95);
    expect(assertions["categories:performance"]?.[1].minScore).toBeGreaterThanOrEqual(0.9);
    expect(assertions["categories:accessibility"]?.[1].minScore).toBeGreaterThanOrEqual(0.95);
    expect(lhciConfig.ci.collect.url.some((u) => u.includes("/en/blog/welcome-to-your-agent-ready-blog"))).toBe(true);
  });
});
