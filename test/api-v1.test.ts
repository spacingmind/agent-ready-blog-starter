import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../scripts/blog";

const BOOTSTRAP_KEY = "test-bootstrap-key";
const worker = (exports as typeof exports & { default: Fetcher }).default;

// Minimal valid 1x1 transparent PNG
const PNG_1X1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function auth(key = BOOTSTRAP_KEY): Record<string, string> {
  return { Authorization: `Bearer ${key}` };
}

async function apiFetch(path: string, init: RequestInit = {}) {
  return worker.fetch(`https://example.com${path}`, init);
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec(
    "DELETE FROM article_media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles; DELETE FROM media; DELETE FROM api_keys;",
  );
  const listed = await env.MEDIA.list();
  for (const obj of listed.objects) {
    await env.MEDIA.delete(obj.key);
  }
});

describe("Content API v1 E2E (built Worker)", () => {
  it("bad_key_401: missing or invalid Bearer key returns 401 unauthorized", async () => {
    const r1 = await apiFetch("/api/v1/site");
    expect(r1.status).toBe(401);
    expect(r1.headers.get("x-robots-tag")).toContain("noindex");
    expect((await r1.json() as { error: { code: string } }).error.code).toBe("unauthorized");

    const r2 = await apiFetch("/api/v1/site", { headers: auth("wrong-key") });
    expect(r2.status).toBe(401);
  });

  it("public discovery endpoints: openapi.json, frontmatter.schema.json, and authenticated /site", async () => {
    const oa = await apiFetch("/api/v1/openapi.json");
    expect(oa.status).toBe(200);
    const spec = (await oa.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/articles"]).toBeDefined();

    const fm = await apiFetch("/api/v1/frontmatter.schema.json");
    expect(fm.status).toBe(200);
    const schema = (await fm.json()) as { $schema: string; properties: Record<string, unknown> };
    expect(schema.$schema).toContain("2020-12");
    expect(schema.properties.title).toBeDefined();

    const site = await apiFetch("/api/v1/site", { headers: auth() });
    expect(site.status).toBe(200);
    const info = (await site.json()) as { name: string; locales: string[]; scopes: string[]; links: Record<string, string> };
    expect(info.locales).toEqual(["en", "vi"]);
    expect(info.scopes).toContain("admin");
    expect(info.links.openapi).toContain("/api/v1/openapi.json");
  });

  it("keys_hashed_shown_once & scope_write_cannot_publish", async () => {
    const createRes = await apiFetch("/api/v1/keys", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "writer-agent", scopes: ["read_drafts", "write"] }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; key: string; key_prefix: string; scopes: string[] };
    expect(created.key.startsWith("blog_")).toBe(true);
    expect(created.scopes).toEqual(["read_drafts", "write"]);

    // Key is stored hashed in D1, never plaintext
    const row = await env.DB.prepare("SELECT key_hash FROM api_keys WHERE id = ?1").bind(created.id).first<{ key_hash: string }>();
    expect(row?.key_hash).toBeDefined();
    expect(row?.key_hash).not.toBe(created.key);

    // List keys never exposes raw key or key_hash
    const listRes = await apiFetch("/api/v1/keys", { headers: auth() });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { items: Array<Record<string, unknown>> };
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.key).toBeUndefined();
    expect(listed.items[0]?.key_hash).toBeUndefined();

    // Writer key can create & edit drafts
    const draftRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(created.key), "Content-Type": "application/json" },
      body: JSON.stringify({ locale: "en", title: "Draft by Writer Agent", body_markdown: "## Intro\n\nHello world." }),
    });
    expect(draftRes.status).toBe(201);
    const draft = (await draftRes.json()) as { id: string; status: string; preview_url: string | null };
    expect(draft.status).toBe("draft");
    expect(draft.preview_url).toContain("/preview/");

    // Writer key gets 403 insufficient_scope on publish, delete, and keys
    const pubRes = await apiFetch(`/api/v1/articles/${draft.id}/publish`, {
      method: "POST",
      headers: auth(created.key),
    });
    expect(pubRes.status).toBe(403);
    expect((await pubRes.json() as { error: { code: string } }).error.code).toBe("insufficient_scope");

    const delRes = await apiFetch(`/api/v1/articles/${draft.id}`, {
      method: "DELETE",
      headers: auth(created.key),
    });
    expect(delRes.status).toBe(403);

    // Publish with admin key, then verify writer-only key cannot unpublish via PUT { status: "draft" }
    const adminPub = await apiFetch(`/api/v1/articles/${draft.id}/publish`, {
      method: "POST",
      headers: auth(),
    });
    expect(adminPub.status).toBe(200);
    const putUnpub = await apiFetch(`/api/v1/articles/${draft.id}`, {
      method: "PUT",
      headers: { ...auth(created.key), "Content-Type": "application/json" },
      body: JSON.stringify({
        locale: "en",
        title: "Trying to unpublish",
        body_markdown: "## Intro\n\nBody.",
        status: "draft",
      }),
    });
    expect(putUnpub.status).toBe(403);
    expect((await putUnpub.json() as { error: { code: string } }).error.code).toBe("insufficient_scope");

    // Revoking key invalidates it immediately
    const revRes = await apiFetch(`/api/v1/keys/${created.id}`, { method: "DELETE", headers: auth() });
    expect(revRes.status).toBe(200);
    const afterRevoke = await apiFetch("/api/v1/site", { headers: auth(created.key) });
    expect(afterRevoke.status).toBe(401);
  });

  it("crud_rest_full_cycle, etag_if_match_conflict, put_idempotent_resend, seo_warnings_returned_not_blocking", async () => {
    // PUT idempotent create (201) then resend (200)
    const putBody = {
      locale: "en",
      title: "Short",
      body_markdown: "# Bad H1\n\nToo short.",
      tags: ["Cloudflare Workers", "SEO"],
    };
    const put1 = await apiFetch("/api/v1/articles/custom-1", {
      method: "PUT",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify(putBody),
    });
    expect(put1.status).toBe(201);
    expect(put1.headers.get("etag")).toBe('"v1"');
    const a1 = (await put1.json()) as { id: string; version: number; tags: string[]; seo_warnings: Array<{ code: string }> };
    expect(a1.id).toBe("custom-1");
    expect(a1.tags).toEqual(["cloudflare-workers", "seo"]);
    expect(a1.seo_warnings.some((w) => w.code === "h1_in_body")).toBe(true);
    expect(a1.seo_warnings.some((w) => w.code === "title_too_short")).toBe(true);

    const put2 = await apiFetch("/api/v1/articles/custom-1", {
      method: "PUT",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify(putBody),
    });
    expect(put2.status).toBe(200);
    expect(put2.headers.get("etag")).toBe('"v2"');

    // Stale If-Match returns 409 version_conflict with current_version
    const stale = await apiFetch("/api/v1/articles/custom-1", {
      method: "PATCH",
      headers: { ...auth(), "Content-Type": "application/json", "If-Match": '"v1"' },
      body: JSON.stringify({ title: "Updated Title Here" }),
    });
    expect(stale.status).toBe(409);
    const conflict = (await stale.json()) as { error: { code: string; current_version: number } };
    expect(conflict.error.code).toBe("version_conflict");
    expect(conflict.error.current_version).toBe(2);

    // Matching If-Match succeeds
    const okPatch = await apiFetch("/api/v1/articles/custom-1", {
      method: "PATCH",
      headers: { ...auth(), "Content-Type": "application/json", "If-Match": '"v2"' },
      body: JSON.stringify({ title: "Updated Title for Agent Blog" }),
    });
    expect(okPatch.status).toBe(200);
    expect(okPatch.headers.get("etag")).toBe('"v3"');

    // GET /articles/{id}/seo returns seo_warnings
    const seoRes = await apiFetch("/api/v1/articles/custom-1/seo", { headers: auth() });
    expect(seoRes.status).toBe(200);
    const seo = (await seoRes.json()) as { article_id: string; seo_warnings: Array<{ code: string }> };
    expect(seo.article_id).toBe("custom-1");
    expect(seo.seo_warnings.some((w) => w.code === "h1_in_body")).toBe(true);

    // Publish -> visible on GET /tags -> Unpublish
    const pubRes = await apiFetch("/api/v1/articles/custom-1/publish", {
      method: "POST",
      headers: { ...auth(), "If-Match": '"v3"' },
    });
    expect(pubRes.status).toBe(200);
    const tagsRes = await apiFetch("/api/v1/tags?locale=en", { headers: auth() });
    expect(tagsRes.status).toBe(200);
    const tags = (await tagsRes.json()) as { items: Array<{ tag: string; count: number }> };
    expect(tags.items).toContainEqual({ tag: "cloudflare-workers", count: 1 });

    const unpubRes = await apiFetch("/api/v1/articles/custom-1/unpublish", {
      method: "POST",
      headers: auth(),
    });
    expect(unpubRes.status).toBe(200);
    expect((await unpubRes.json() as { status: string }).status).toBe("draft");
  });

  it("publish_roundtrip_en_vi, slug_vietnamese_diacritics_stripped, slug_change_301_from_history, soft_then_hard_delete (410)", async () => {
    const enRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({
        translation_key: "pair-1",
        locale: "en",
        title: "Hello Bilingual World",
        body_markdown: "## Hello\n\nEnglish body content.",
      }),
    });
    expect(enRes.status).toBe(201);
    const en = (await enRes.json()) as { id: string; slug: string; preview_url: string };

    const viRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({
        translation_key: "pair-1",
        locale: "vi",
        title: "Tiếng Việt Đường Phố",
        body_markdown: "## Xin chào\n\nNội dung tiếng Việt.",
      }),
    });
    expect(viRes.status).toBe(201);
    const vi = (await viRes.json()) as { id: string; slug: string };
    expect(vi.slug).toBe("tieng-viet-duong-pho");

    // Draft is NOT public (404), but preview works
    expect((await apiFetch(`/en/blog/${en.slug}`)).status).toBe(404);
    const previewPath = new URL(en.preview_url).pathname;
    expect((await apiFetch(previewPath)).status).toBe(200);

    // Duplicate slug in same locale -> 409 slug_taken
    const dupSlug = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ locale: "vi", slug: "tieng-viet-duong-pho", title: "Another", body_markdown: "Body" }),
    });
    expect(dupSlug.status).toBe(409);
    expect((await dupSlug.json() as { error: { code: string } }).error.code).toBe("slug_taken");

    // Publish both and verify public pages + hreflang
    await apiFetch(`/api/v1/articles/${en.id}/publish`, { method: "POST", headers: auth() });
    await apiFetch(`/api/v1/articles/${vi.id}/publish`, { method: "POST", headers: auth() });

    const enPage = await apiFetch(`/en/blog/${en.slug}`);
    expect(enPage.status).toBe(200);
    const enHtml = await enPage.text();
    expect(enHtml).toContain(`hreflang="vi"`);
    expect(enHtml).toContain(`/vi/blog/${vi.slug}`);

    // Change EN slug -> old slug answers 301 to new slug
    const rename = await apiFetch(`/api/v1/articles/${en.id}`, {
      method: "PATCH",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "hello-bilingual-world-v2" }),
    });
    expect(rename.status).toBe(200);

    const oldSlugRes = await apiFetch(`/en/blog/${en.slug}`, { redirect: "manual" });
    expect(oldSlugRes.status).toBe(301);
    expect(oldSlugRes.headers.get("location")).toBe("/en/blog/hello-bilingual-world-v2");

    // Soft delete hides article (404)
    const softDel = await apiFetch(`/api/v1/articles/${en.id}`, { method: "DELETE", headers: auth() });
    expect(softDel.status).toBe(200);
    expect((await apiFetch("/en/blog/hello-bilingual-world-v2")).status).toBe(404);

    // Hard delete turns BOTH the current slug AND the previous slug into 410 Gone
    const hardDel = await apiFetch(`/api/v1/articles/${en.id}?hard=true`, { method: "DELETE", headers: auth() });
    expect(hardDel.status).toBe(200);
    expect((await apiFetch("/en/blog/hello-bilingual-world-v2")).status).toBe(410);
    expect((await apiFetch(`/en/blog/${en.slug}`)).status).toBe(410);
  });

  it("media_upload_dedupe_same_sha, media_alt_required, media_source_url_ssrf_blocked, media_delete_referenced_409, and /media delivery", async () => {
    // Missing alt -> 422
    const noAltForm = new FormData();
    noAltForm.append("file", new File([PNG_1X1], "pixel.png", { type: "image/png" }));
    const noAltRes = await apiFetch("/api/v1/media", { method: "POST", headers: auth(), body: noAltForm });
    expect(noAltRes.status).toBe(422);

    // SSRF blocked -> 422
    const ssrfRes = await apiFetch("/api/v1/media", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ source_url: "http://169.254.169.254/latest/meta-data/", alt: "evil" }),
    });
    expect(ssrfRes.status).toBe(422);

    // Valid upload -> 201
    const form1 = new FormData();
    form1.append("file", new File([PNG_1X1], "pixel.png", { type: "image/png" }));
    form1.append("alt", "A transparent pixel");
    const up1 = await apiFetch("/api/v1/media", { method: "POST", headers: auth(), body: form1 });
    expect(up1.status).toBe(201);
    const m1 = (await up1.json()) as { id: string; url: string; sha256: string; width: number; height: number; mime: string };
    expect(m1.mime).toBe("image/png");
    expect(m1.width).toBe(1);
    expect(m1.height).toBe(1);

    // Dedupe same bytes -> 200 with same id
    const form2 = new FormData();
    form2.append("file", new File([PNG_1X1], "copy.png", { type: "image/png" }));
    form2.append("alt", "Duplicate");
    const up2 = await apiFetch("/api/v1/media", { method: "POST", headers: auth(), body: form2 });
    expect(up2.status).toBe(200);
    const m2 = (await up2.json()) as { id: string; deduplicated: boolean };
    expect(m2.id).toBe(m1.id);
    expect(m2.deduplicated).toBe(true);

    // Public /media/<sha256>.png delivery with immutable cache & 304
    const getMedia = await apiFetch(m1.url);
    expect(getMedia.status).toBe(200);
    expect(getMedia.headers.get("content-type")).toBe("image/png");
    expect(getMedia.headers.get("cache-control")).toContain("immutable");
    const etag = getMedia.headers.get("etag")!;
    const notMod = await apiFetch(m1.url, { headers: { "If-None-Match": etag } });
    expect(notMod.status).toBe(304);

    // Reference media in an article -> DELETE returns 409 media_referenced
    const artRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({
        locale: "en",
        title: "Article Using Media",
        body_markdown: `## Pic\n\n![Pixel](${m1.url})`,
      }),
    });
    expect(artRes.status).toBe(201);
    const art = (await artRes.json()) as { id: string };

    const delRef = await apiFetch(`/api/v1/media/${m1.id}`, { method: "DELETE", headers: auth() });
    expect(delRef.status).toBe(409);
    const delRefBody = (await delRef.json()) as { error: { code: string; article_ids: string[] } };
    expect(delRefBody.error.code).toBe("media_referenced");
    expect(delRefBody.error.article_ids).toEqual([art.id]);

    // Soft delete article -> media can now be deleted
    await apiFetch(`/api/v1/articles/${art.id}`, { method: "DELETE", headers: auth() });
    const delOk = await apiFetch(`/api/v1/media/${m1.id}`, { method: "DELETE", headers: auth() });
    expect(delOk.status).toBe(200);
  });

  it("crud_cli_full_cycle & cli_rewrites_local_image_paths against real Worker", async () => {
    const md = [
      "---",
      "title: CLI Post With Local Images",
      "locale: en",
      "cover: ./cover.png",
      "cover_alt: Cover pixel",
      "tags: [CLI, Agent Ready]",
      "---",
      "",
      "## Demo",
      "",
      "Here is a local image: ![Inline pixel](./inline.png)",
    ].join("\n");

    const files: Record<string, Uint8Array> = {
      "/posts/demo.md": new TextEncoder().encode(md),
      "/posts/cover.png": PNG_1X1,
      "/posts/inline.png": PNG_1X1,
    };

    const workerFetch: typeof fetch = (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return worker.fetch(url, init);
    };
    const cliEnv = { BLOG_URL: "https://example.com", BLOG_API_KEY: BOOTSTRAP_KEY };

    let createOut = "";
    const c1 = await runCli(["create", "/posts/demo.md"], {
      fetchFn: workerFetch,
      env: cliEnv,
      readFile: (p) => {
        const b = files[p];
        if (!b) throw new Error(`missing file: ${p}`);
        return b;
      },
      stdout: (s) => { createOut += s; },
      stderr: () => {},
    });
    expect(c1).toBe(0);
    const created = JSON.parse(createOut) as { id: string; cover_media_id: string | null; body_markdown: string; tags: string[] };
    expect(created.cover_media_id).toBeTruthy();
    expect(created.body_markdown).toMatch(/!\[Inline pixel\]\(\/media\/[a-f0-9]{64}\.png\)/);
    expect(created.tags).toEqual(["agent-ready", "cli"]);

    // Publish via CLI
    let pubOut = "";
    const c2 = await runCli(["publish", created.id], {
      fetchFn: workerFetch,
      env: cliEnv,
      stdout: (s) => { pubOut += s; },
      stderr: () => {},
    });
    expect(c2).toBe(0);
    expect((JSON.parse(pubOut) as { status: string }).status).toBe("published");

    // Get via CLI
    let getOut = "";
    const c3 = await runCli(["get", created.id], {
      fetchFn: workerFetch,
      env: cliEnv,
      stdout: (s) => { getOut += s; },
      stderr: () => {},
    });
    expect(c3).toBe(0);
    expect((JSON.parse(getOut) as { id: string }).id).toBe(created.id);

    // Delete via CLI
    const c4 = await runCli(["delete", created.id, "--hard"], {
      fetchFn: workerFetch,
      env: cliEnv,
      stdout: () => {},
      stderr: () => {},
    });
    expect(c4).toBe(0);
  });
});

describe("cover E2E", () => {
  it("401 no/bad key", async () => {
    const r1 = await apiFetch("/api/v1/articles/x/cover", { method: "POST" });
    expect(r1.status).toBe(401);
    const r2 = await apiFetch("/api/v1/articles/x/cover", { method: "POST", headers: auth("bad") });
    expect(r2.status).toBe(401);
  });

  it("403 insufficient scope", async () => {
    const createRes = await apiFetch("/api/v1/keys", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "reader", scopes: ["read_drafts"] }),
    });
    const created = (await createRes.json()) as { key: string };
    const r = await apiFetch("/api/v1/articles/x/cover", { method: "POST", headers: auth(created.key) });
    expect(r.status).toBe(403);
  });

  it("422 prompt too long", async () => {
    const createRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ locale: "en", title: "T", body_markdown: "word ".repeat(120) }),
    });
    const art = (await createRes.json()) as { id: string; version: number };
    const r = await apiFetch(`/api/v1/articles/${art.id}/cover`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "x".repeat(1001) }),
    });
    expect(r.status).toBe(422);
  });

  it("409 stale If-Match", async () => {
    const createRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ locale: "en", title: "T", body_markdown: "word ".repeat(120) }),
    });
    const art = (await createRes.json()) as { id: string; version: number };
    const r = await apiFetch(`/api/v1/articles/${art.id}/cover`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json", "If-Match": `"v${art.version + 999}"` },
      body: JSON.stringify({}),
    });
    expect(r.status).toBe(409);
  });

  it("503 ai_unavailable on valid request", async () => {
    const createRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ locale: "en", title: "T", body_markdown: "word ".repeat(120) }),
    });
    const art = (await createRes.json()) as { id: string };
    const r = await apiFetch(`/api/v1/articles/${art.id}/cover`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(r.status).toBe(503);
    const data = (await r.json()) as { error: { code: string } };
    expect(data.error.code).toBe("ai_unavailable");
  });

  it("cover_missing warning present then gone", async () => {
    const createRes = await apiFetch("/api/v1/articles", {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ locale: "en", title: "T", body_markdown: "word ".repeat(120) }),
    });
    const art = (await createRes.json()) as { id: string; seo_warnings?: any[] };
    expect((art.seo_warnings ?? []).some((w: any) => w.code === "cover_missing")).toBe(true);

    const form = new FormData();
    form.append("file", new Blob([PNG_1X1], { type: "image/png" }), "cover.png");
    form.append("alt", "Cover image");
    const uploadRes = await apiFetch("/api/v1/media", {
      method: "POST",
      headers: auth(),
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const media = (await uploadRes.json()) as { id: string };

    const patchRes = await apiFetch(`/api/v1/articles/${art.id}`, {
      method: "PATCH",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ cover_media_id: media.id }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { seo_warnings?: any[] };
    expect((patched.seo_warnings ?? []).some((w: any) => w.code === "cover_missing")).toBe(false);
  });
});
