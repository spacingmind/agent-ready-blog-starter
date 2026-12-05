import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { handleMcpJsonRpc } from "../src/lib/mcp/protocol";
import { buildPublicMcpTools, buildMcpServerCard } from "../src/lib/mcp/public-tools";
import { buildAdminMcpTools } from "../src/lib/mcp/admin-tools";
import { getSiteConfig } from "../src/lib/i18n";

const SITE = () => getSiteConfig(env);

function rpc(tools: any, method: string, params?: any, id = 1) {
  const req = new Request("http://x/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  return handleMcpJsonRpc(req, { name: "test", version: "1.0.0" }, tools);
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec("DELETE FROM article_media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles; DELETE FROM media; DELETE FROM api_keys;");
  const listed = await env.MEDIA.list();
  for (const obj of listed.objects) await env.MEDIA.delete(obj.key);
});

describe("mcp", () => {
  it("mcp_tools_and_server_card", async () => {
    const site = SITE();
    const tools = buildPublicMcpTools(env.DB, site);
    expect(tools.map((t) => t.name)).toEqual(["list_posts", "get_post", "search_posts"]);
    const card = buildMcpServerCard(site) as any;
    expect(card.protocolVersion).toBe("2025-03-26");
    expect(card.transport.type).toBe("streamable-http");
    expect(card.transport.url).toBe("https://example.com/mcp");
    expect(card.authentication.required).toBe(false);
    expect(card.capabilities.tools).toEqual({});
    expect(card.tools).toHaveLength(3);
  });

  it("draft_not_public", async () => {
    const site = SITE();
    // create draft via admin tools with bootstrap key
    const key = { id: "b", name: "bootstrap", scopes: ["read_drafts", "write", "publish", "delete", "admin"], isBootstrap: true } as any;
    const adminTools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });
    const createRes = await rpc(adminTools, "tools/call", { name: "create_article", arguments: { locale: "en", title: "Draft Post", body_markdown: "body" } });
    await createRes.json();

    const publicTools = buildPublicMcpTools(env.DB, site);
    const listRes = await rpc(publicTools, "tools/call", { name: "list_posts", arguments: { locale: "en" } });
    const listJson = await listRes.json() as any;
    const items = JSON.parse(listJson.result.content[0].text);
    expect(items).toHaveLength(0);

    // get_post should fail for draft slug
    const getRes = await rpc(publicTools, "tools/call", { name: "get_post", arguments: { locale: "en", slug: "draft-post" } });
    const getJson = await getRes.json() as any;
    expect(getJson.result.isError).toBe(true);
  });

  it("scope_tools_hidden_in_mcp", async () => {
    const site = SITE();
    const key = { id: "w", name: "writer", scopes: ["write"], isBootstrap: false } as any;
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });
    const names = tools.map((t) => t.name);
    expect(names).toContain("list_articles");
    expect(names).toContain("get_article");
    expect(names).toContain("create_article");
    expect(names).toContain("update_article");
    expect(names).toContain("upload_media");
    expect(names).not.toContain("publish_article");
    expect(names).not.toContain("unpublish_article");
    expect(names).not.toContain("delete_article");
  });

  it("crud_admin_mcp_full_cycle", async () => {
    const site = SITE();
    const key = { id: "b", name: "bootstrap", scopes: ["read_drafts", "write", "publish", "delete", "admin"], isBootstrap: true } as any;
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });

    // create
    const cRes = await rpc(tools, "tools/call", { name: "create_article", arguments: { locale: "en", title: "Hello", body_markdown: "## Hi" } });
    const cJson = await cRes.json() as any;
    const created = JSON.parse(cJson.result.content[0].text);
    expect(created.status).toBe("draft");

    // update
    const uRes = await rpc(tools, "tools/call", { name: "update_article", arguments: { id: created.id, title: "Hello Updated" } });
    const uJson = await uRes.json() as any;
    const updated = JSON.parse(uJson.result.content[0].text);
    expect(updated.title).toBe("Hello Updated");

    // publish
    const pRes = await rpc(tools, "tools/call", { name: "publish_article", arguments: { id: created.id } });
    const pJson = await pRes.json() as any;
    const published = JSON.parse(pJson.result.content[0].text);
    expect(published.status).toBe("published");

    // unpublish
    const unRes = await rpc(tools, "tools/call", { name: "unpublish_article", arguments: { id: created.id } });
    const unJson = await unRes.json() as any;
    const unpublished = JSON.parse(unJson.result.content[0].text);
    expect(unpublished.status).toBe("draft");

    // delete (soft)
    const dRes = await rpc(tools, "tools/call", { name: "delete_article", arguments: { id: created.id } });
    const dJson = await dRes.json() as any;
    expect(JSON.parse(dJson.result.content[0].text).deleted).toBe(true);
  });

  it("mcp_images_placeholders_replaced", async () => {
    const site = SITE();
    const key = { id: "b", name: "bootstrap", scopes: ["read_drafts", "write", "publish", "delete", "admin"], isBootstrap: true } as any;
    const PNG_1X1 = new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00,0x00,0x0d,0x49,0x48,0x44,0x52,0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x06,0x00,0x00,0x00,0x1f,0x15,0xc4,0x89,0x00,0x00,0x00,0x0a,0x49,0x44,0x41,0x54,0x78,0x9c,0x63,0x00,0x01,0x00,0x00,0x05,0x00,0x01,0x0d,0x0a,0x2d,0xb4,0x00,0x00,0x00,0x00,0x49,0x45,0x4e,0x44,0xae,0x42,0x60,0x82]);
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key, fetchFn: (async () => new Response(PNG_1X1, { status: 200, headers: { "content-type": "image/png" } })) as any });
    const pngUrl = "https://example.com/pixel.png";
    const cRes = await rpc(tools, "tools/call", { name: "create_article", arguments: {
      locale: "en",
      title: "Img Post",
      body_markdown: "See PLACEHOLDER here.",
      images: [{ placeholder: "PLACEHOLDER", source_url: pngUrl, alt: "pixel" }],
    } });
    const cJson = await cRes.json() as any;
    const created = JSON.parse(cJson.result.content[0].text);
    expect(created.body_markdown).not.toContain("PLACEHOLDER");
    expect(created.body_markdown).toContain("/media/");
  });

  it("upload_media base64 valid and >2MiB 413", async () => {
    const site = SITE();
    const key = { id: "b", name: "bootstrap", scopes: ["read_drafts", "write", "publish", "delete", "admin"], isBootstrap: true } as any;
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });
    // valid small base64 png
    const PNG_1X1 = new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00,0x00,0x0d,0x49,0x48,0x44,0x52,0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x06,0x00,0x00,0x00,0x1f,0x15,0xc4,0x89,0x00,0x00,0x00,0x0a,0x49,0x44,0x41,0x54,0x78,0x9c,0x63,0x00,0x01,0x00,0x00,0x05,0x00,0x01,0x0d,0x0a,0x2d,0xb4,0x00,0x00,0x00,0x00,0x49,0x45,0x4e,0x44,0xae,0x42,0x60,0x82]);
    const b64 = btoa(String.fromCharCode(...PNG_1X1));
    const vRes = await rpc(tools, "tools/call", { name: "upload_media", arguments: { alt: "px", base64: b64 } });
    const vJson = await vRes.json() as any;
    expect(vJson.result.isError).not.toBe(true);

    // >2MiB
    const bigB64 = "A".repeat(3 * 1024 * 1024);
    const bigRes = await rpc(tools, "tools/call", { name: "upload_media", arguments: { alt: "big", base64: bigB64 } });
    const bigJson = await bigRes.json() as any;
    expect(bigJson.result.isError).toBe(true);
    const err = JSON.parse(bigJson.result.content[0].text);
    expect(err.error.code).toBe("too_large");
  });
});
describe("mcp generate_cover", () => {
  it("hidden without write scope", () => {
    const site = getSiteConfig(env);
    const key = { id: "r", name: "read", scopes: ["read_drafts"], isBootstrap: true } as any;
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });
    expect(tools.map((t: any) => t.name)).not.toContain("generate_cover");
  });

  it("works with fake ai binding", async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.exec("DELETE FROM article_media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles; DELETE FROM media;");
    const site = getSiteConfig(env);
    const key = { id: "w", name: "write", scopes: ["read_drafts", "write"], isBootstrap: true } as any;
    const { createArticle } = await import("../src/lib/content/service");
    const { article } = await createArticle(env.DB, { locale: "en", title: "Cover Post", bodyMarkdown: "word ".repeat(120) }, { locales: site.locales, siteUrl: site.url });
    const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZxioAAAAASUVORK5CYII=";
    const ai = { run: async () => ({ image: PNG_B64 }) };
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key, ai });
    const res = await rpc(tools, "tools/call", { name: "generate_cover", arguments: { id: article.id } });
    const json = await res.json() as any;
    const data = JSON.parse(json.result.content[0].text);
    expect(data.media.url).toBeTruthy();
    expect(data.attached).toBe(true);
  });

  it("mode background returns only the media and leaves the article unchanged", async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.exec("DELETE FROM article_media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles; DELETE FROM media;");
    const site = getSiteConfig(env);
    const key = { id: "w3", name: "write3", scopes: ["read_drafts", "write"], isBootstrap: true } as any;
    const { createArticle, getArticleById } = await import("../src/lib/content/service");
    const { article } = await createArticle(env.DB, { locale: "en", title: "Cover Post3", bodyMarkdown: "word ".repeat(120) }, { locales: site.locales, siteUrl: site.url });
    const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZxioAAAAASUVORK5CYII=";
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key, ai: { run: async () => ({ image: PNG_B64 }) } });
    const gen = tools.find((t: any) => t.name === "generate_cover") as any;
    expect(gen.inputSchema.properties.mode.enum).toEqual(["attach", "background"]);
    const res = await rpc(tools, "tools/call", { name: "generate_cover", arguments: { id: article.id, mode: "background" } });
    const data = JSON.parse(((await res.json()) as any).result.content[0].text);
    expect(data.attached).toBe(false);
    expect(data.article).toBeUndefined();
    expect(data.media.url).toBeTruthy();
    const after = await getArticleById(env.DB, article.id);
    expect(after?.coverMediaId ?? null).toBeNull();
    expect(after?.version).toBe(article.version);
  });

  it("returns ai_unavailable when ai absent", async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.exec("DELETE FROM article_media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles; DELETE FROM media;");
    const site = getSiteConfig(env);
    const key = { id: "w2", name: "write2", scopes: ["read_drafts", "write"], isBootstrap: true } as any;
    const { createArticle } = await import("../src/lib/content/service");
    const { article } = await createArticle(env.DB, { locale: "en", title: "Cover Post2", bodyMarkdown: "word ".repeat(120) }, { locales: site.locales, siteUrl: site.url });
    const tools = buildAdminMcpTools({ db: env.DB, bucket: env.MEDIA, site, key });
    const res = await rpc(tools, "tools/call", { name: "generate_cover", arguments: { id: article.id } });
    const json = await res.json() as any;
    expect(json.result.isError).toBe(true);
    expect(JSON.parse(json.result.content[0].text).error.code).toBe("ai_unavailable");
  });
});
