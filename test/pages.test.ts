import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, expect, it } from "vitest";
import { isValidSlug } from "../src/lib/slug";

const published = "2025-01-01T00:00:00.000Z";
const updated = "2025-02-02T00:00:00.000Z";
// Wrangler generates types from the source entrypoint. This project runs Astro's built default export.
const worker = (exports as typeof exports & { default: Fetcher }).default;

function insertArticle(id: string, {
  slug = `p1-${id}`,
  locale = "en",
  translationKey = `p1-${id}`,
  title = `Fixture ${id}`,
  seoTitle = null as string | null,
  status = "published",
  publishedAt = published as string | null,
  deletedAt = null as string | null,
  body = "A fixture body.",
  noindex = 0,
} = {}) {
  return env.DB.prepare(
    `INSERT INTO articles
      (id, translation_key, locale, slug, title, seo_title, status, published_at, preview_token,
       created_at, updated_at, deleted_at, body_markdown, noindex)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(`p1-${id}`, translationKey, locale, slug, title, seoTitle, status, publishedAt,
    `P1-token-${id}`, published, updated, deletedAt, body, noindex);
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

  // Ignore any seed articles from later migrations and exercise only these fixtures.
  await env.DB.batch([
    env.DB.prepare("DELETE FROM slug_history"),
    env.DB.prepare("DELETE FROM articles"),
    insertArticle("live", {
      title: "Live article",
      seoTitle: "A deliberately long custom search title for the published English article",
      body: "# Body heading\n\n<script>alert(1)</script>\n\nThis post is live.",
    }),
    insertArticle("vi", { locale: "vi", translationKey: "p1-live", title: "Bài viết thử nghiệm" }),
    insertArticle("draft", { status: "draft", publishedAt: null }),
    insertArticle("fr-draft", { status: "draft", publishedAt: null, translationKey: "p1-live", locale: "fr" }),
    insertArticle("scheduled", { publishedAt: "2999-01-01T00:00:00.000Z" }),
    insertArticle("deleted", { deletedAt: updated }),
    ...Array.from({ length: 10 }, (_, index) => insertArticle(`list-${index}`, {
      publishedAt: `2024-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
      noindex: index === 0 ? 1 : 0,
    })),
    env.DB.prepare(
      "INSERT INTO slug_history (locale, slug, article_id, created_at) VALUES ('en', 'p1-old', 'p1-live', ?), ('vi', 'p1-tombstone', NULL, ?)",
    ).bind(updated, updated),
    env.DB.prepare(
      "INSERT INTO article_tags (article_id, tag) VALUES ('p1-live', 'p1-thin'), ('p1-draft', 'p1-thin'), ('p1-live', 'p1-common'), ('p1-list-1', 'p1-common')",
    ),
  ]);
});

function request(path: string, init: RequestInit = {}) {
  return worker.fetch(new Request(`https://example.com${path}`, { redirect: "manual", ...init }));
}

async function expectRedirect(path: string, status: number, location: string, init?: RequestInit) {
  const response = await request(path, init);
  expect(response.status).toBe(status);
  expect(response.headers.get("Location")).toBe(location);
  return response;
}

it("not_found_404_status", async () => {
  for (const [path, locale] of [
    ["/vi/blog/p1-missing", "vi"],
    ["/vi/unknown", "vi"],
    ["/fr/blog", "en"],
    ["/en/blog/tag/p1-unknown", "en"],
  ] as const) {
    const response = await request(path);
    expect(response.status, path).toBe(404);
    const html = await response.text();
    expect(html).toContain(`<html lang="${locale}"`);
    expect(html).toContain(`href="/${locale}/blog"`);
  }
});

it("hard_delete_410", async () => {
  const response = await request("/vi/blog/p1-tombstone");
  expect(response.status).toBe(410);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(await response.text()).toContain("<h1>Bài viết này đã bị gỡ bỏ</h1>");
});

it("slug_change_301_from_history", async () => {
  await expectRedirect("/en/blog/p1-old?ref=feed", 301, "/en/blog/p1-live?ref=feed");
});

it("single_h1_rule", async () => {
  for (const path of ["/en/blog/p1-live", "/en/blog", "/en/blog/tag/p1-thin"]) {
    const response = await request(path);
    expect(response.status).toBe(200);
    expect((await response.text()).match(/<h1(?:\s|>)/g)).toHaveLength(1);
  }
});

it("tag_page_noindex_when_thin", async () => {
  const thin = await request("/en/blog/tag/p1-thin");
  expect(thin.status).toBe(200);
  expect(thin.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(await thin.text()).toContain('<meta name="robots" content="noindex"');
  const common = await request("/en/blog/tag/p1-common");
  expect(common.status).toBe(200);
  expect(common.headers.has("X-Robots-Tag")).toBe(false);
  expect(await common.text()).not.toContain('<meta name="robots"');
});

it("draft_not_public", async () => {
  for (const id of ["draft", "scheduled", "deleted"]) {
    expect((await request(`/en/blog/p1-${id}`)).status).toBe(404);
  }

  for (const [id, status] of [["draft", 200], ["live", 200], ["missing", 404]] as const) {
    const preview = await request(`/preview/P1-token-${id}`);
    expect(preview.status).toBe(status);
    expect(preview.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(preview.headers.get("Cache-Control")).toBe("private, no-store");
    const html = await preview.text();
    expect(html).toContain('<meta name="robots" content="noindex, nofollow"');
    expect(html).not.toContain("/preview/");
    if (id === "draft") expect(html).toContain("<h1>Fixture draft</h1>");
  }
});

it("hreflang_and_x_default_between_en_vi", async () => {
  for (const path of ["/en/blog/p1-live", "/vi/blog/p1-vi"]) {
    const response = await request(path);
    expect(response.status).toBe(200);
    const html = await response.text();
    for (const [locale, expected] of [
      ["en", "/en/blog/p1-live"],
      ["vi", "/vi/blog/p1-vi"],
      ["x-default", "/en/blog/p1-live"],
    ]) {
      expect(html).toContain(`hreflang="${locale}" href="https://example.com${expected}"`);
    }
    expect(html).not.toContain('hreflang="fr"');
    expect(html).toContain('href="/vi/blog/p1-vi" hreflang="vi"');
  }
});

it("root_redirects_by_accept_language_and_cookie", async () => {
  const response = await expectRedirect("/", 302, "/vi/blog", {
    headers: { "Accept-Language": "en;q=0.4, vi-VN;q=0.9" },
  });
  expect(response.headers.get("Vary")).toBe("Accept-Language, Cookie");
  await expectRedirect("/", 302, "/en/blog", { headers: { "Accept-Language": "vi", Cookie: "locale=en" } });
  await expectRedirect("/", 302, "/vi/blog", { headers: { "Accept-Language": "vi", Cookie: "locale=es" } });
  await expectRedirect("/", 302, "/en/blog");
  const setCookie = await request("/set-locale/vi?to=/vi/blog");
  expect(setCookie.status).toBe(302);
  expect(setCookie.headers.get("Location")).toBe("/vi/blog");
  expect(setCookie.headers.get("Set-Cookie")).toMatch(/locale=vi; Max-Age=31536000; Path=\/; (HttpOnly; Secure; )?SameSite=Lax/i);
  expect(setCookie.headers.get("Cache-Control")).toContain("no-store");
});

it("trailing_slash_and_uppercase_redirect", async () => {
  await expectRedirect("/en/blog/p1-live/", 301, "/en/blog/p1-live");
  await expectRedirect("/EN/BLOG/P1-LIVE/?test=1", 301, "/en/blog/p1-live?test=1");
  await expectRedirect("/vi/blog/", 301, "/vi/blog");
  await expectRedirect("/en/blog/%50%31-live", 301, "/en/blog/p1-live");
});

it("title_max_60_chars", async () => {
  const html = await (await request("/en/blog/p1-live")).text();
  const title = html.match(/<title>(.*?)<\/title>/)?.[1];
  expect(title).toMatch(/^A deliberately long .*… · My Agent-Ready Blog$/);
  expect(title?.length).toBeLessThanOrEqual(60);
});

it("security_headers_present", async () => {
  const response = await request("/en/blog/p1-live");
  expect(response.headers.get("Content-Security-Policy")).toContain("script-src 'self' 'sha256-");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  expect(response.headers.get("Permissions-Policy")).toContain("geolocation=()");
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  const redirect = await request("/");
  expect(redirect.headers.get("X-Frame-Options")).toBe("DENY");
  expect(redirect.headers.has("Content-Security-Policy")).toBe(false);
});

it("legacy_locale_less_url_301", async () => {
  await expectRedirect("/blog", 301, "/en/blog");
  await expectRedirect("/blog/P1-LIVE/", 301, "/en/blog/p1-live");
});

it("markdown_sanitized_script_stripped", async () => {
  let proseScripts = 0;
  const response = new HTMLRewriter().on(".prose script", { element: () => { proseScripts++; } })
    .transform(await request("/en/blog/p1-live"));
  expect(await response.text()).toContain("<h2>Body heading</h2>");
  expect(proseScripts).toBe(0);
});

it("index_pagination_canonical", async () => {
  const index = await request("/en/blog");
  expect(index.status).toBe(200);
  const first = await index.text();
  expect(first).toContain('rel="canonical" href="https://example.com/en/blog"');
  expect(first).toContain('rel="next" href="https://example.com/en/blog/page/2"');
  expect(first.match(/class="article-card"/g)).toHaveLength(10);
  expect(first.indexOf('href="/en/blog/p1-live"')).toBeLessThan(first.indexOf('href="/en/blog/p1-list-9"'));
  expect(first).not.toContain("/en/blog/p1-list-0");

  const page = await request("/en/blog/page/2");
  expect(page.status).toBe(200);
  const second = await page.text();
  expect(second).toContain('rel="canonical" href="https://example.com/en/blog/page/2"');
  expect(second).toContain('rel="prev" href="https://example.com/en/blog"');
  expect(second.match(/class="article-card"/g)).toHaveLength(1);
  expect(second).toContain("/en/blog/p1-list-0");

  await expectRedirect("/en/blog/page/1", 301, "/en/blog");
  expect((await request("/en/blog/page/3")).status).toBe(404);
  expect((await request("/vi/blog/page/2")).status).toBe(404);
});

it("restricts_page_methods_and_supports_head", async () => {
  for (const path of ["/", "/en/blog", "/en/blog/p1-live", "/en/blog/page/2", "/en/blog/tag/p1-thin", "/preview/P1-token-draft", "/blog"]) {
    const response = await request(path, { method: "POST" });
    expect(response.status, path).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
  }
  const head = await request("/en/blog/p1-live", { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(await head.text()).toBe("");
});

it("renders_article_metadata_and_verification_tags", async () => {
  const html = await (await request("/en/blog/p1-live")).text();
  expect(html).toContain('<meta property="og:type" content="article"');
  expect(html).toContain('<meta property="article:modified_time" content="2025-02-02T00:00:00.000Z"');
  expect(html).toContain('<meta property="article:tag" content="p1-thin"');
  expect(html).toContain('<meta name="twitter:card" content="summary_large_image"');
  expect(html).toContain('<meta name="google-site-verification" content="google-test"');
  expect(html).toContain('<meta name="msvalidate.01" content="bing-test"');
  expect(html).not.toContain("og:image");
  const noindex = await request("/en/blog/p1-list-0");
  expect(noindex.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(await noindex.text()).toContain('<meta name="robots" content="noindex"');
});

it("rejects_reserved_route_slugs", () => {
  expect(isValidSlug("page")).toBe(false);
  expect(isValidSlug("tag")).toBe(false);
});

it("malformed_percent_encoding_is_4xx_and_listings_have_descriptions", async () => {
  expect([400, 404]).toContain((await request("/en/blog/tag/%E0%A4%A")).status);
  const html = await (await request("/en/blog")).text();
  expect(html).toMatch(/<meta name="description" content="[^"]+"/);
});

it("draft_scheduled_deleted_absent_from_listings_tags_and_preview_of_deleted_is_404", async () => {
  for (const path of ["/en/blog", "/en/blog/tag/p1-thin", "/en/blog/tag/p1-common"]) {
    const html = await (await request(path)).text();
    for (const id of ["draft", "scheduled", "deleted"]) {
      expect(html, `${path} leaks ${id}`).not.toContain(`/en/blog/p1-${id}"`);
    }
  }
  expect((await request("/preview/P1-token-deleted")).status).toBe(404);
  expect((await request("/preview/P1-token-draft")).status).toBe(200);
});

it("pagination_edge_cases_are_404_or_redirect", async () => {
  for (const n of ["0", "-1", "abc", "99999999999999999999"]) {
    expect((await request(`/en/blog/page/${n}`)).status, n).toBe(404);
  }
  await expectRedirect("/en/blog/page/1", 301, "/en/blog");
});

it("non_locale_blog_paths_are_not_405", async () => {
  expect((await request("/fr/blog", { method: "POST" })).status).not.toBe(405);
});

it("cacheable_public_pages_omit_set_cookie", async () => {
  const first = await request("/en/blog");
  expect(first.headers.get("Set-Cookie")).toBeNull();
  expect(first.headers.get("Cache-Control")).toContain("public");
  const post = await request("/en/blog/p1-live");
  expect(post.headers.get("Set-Cookie")).toBeNull();
  expect(post.headers.get("Cache-Control")).toContain("public");
  const notFound = await request("/en/blog/p1-missing");
  expect(notFound.headers.get("Set-Cookie")).toBeNull();
});
