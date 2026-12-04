import { describe, it, expect } from "vitest";
import { parseMarkdownFile, findLocalImages, rewriteLocalImages, runCli } from "../scripts/blog";

describe("parseMarkdownFile", () => {
  it("parses", () => {
    const raw = "---\ntitle: Hello\nlocale: en\ntags: [a, b]\nnoindex: true\n---\nbody here";
    const r = parseMarkdownFile(raw);
    expect(r.meta.title).toBe("Hello");
    expect(r.meta.tags).toEqual(["a", "b"]);
    expect(r.meta.noindex).toBe(true);
    expect(r.body.trim()).toBe("body here");
  });
  it("multi list", () => {
    const raw = "---\ntags:\n- a\n- b\n---\nbody";
    const r = parseMarkdownFile(raw);
    expect(r.meta.tags).toEqual(["a", "b"]);
  });
});

describe("findLocalImages", () => {
  it("finds local", () => {
    const r = findLocalImages("![alt](img.png) ![x](https://a.com/b.png)");
    expect(r.length).toBe(1);
    expect(r[0]!.rawPath).toBe("img.png");
  });
});

describe("rewriteLocalImages", () => {
  it("cover/body/dedupe/alt error", async () => {
    const meta = { title: "T", cover: "cover.png", cover_alt: "Cover", og_image: "og.png", body: "" };
    const body = "![a](a.png) ![a](a.png)";
    const uploaded: any[] = [];
    const uploadFile = async (filePath: string, alt: string) => {
      uploaded.push({ filePath, alt });
      return { id: "id-" + uploaded.length, url: "http://u/" + uploaded.length };
    };
    const r = await rewriteLocalImages({ baseDir: "/tmp", meta, body, uploadFile });
    expect(r.uploadedCount).toBe(3); // cover, og, a (deduped)
    expect(r.meta.cover_media_id).toBeDefined();
    expect(r.meta.og_image_media_id).toBeDefined();
    expect(r.body).toContain("http://u/");
  });
  it("missing alt throws", async () => {
    await expect(rewriteLocalImages({ baseDir: "/tmp", meta: {}, body: "![](a.png)", uploadFile: async () => ({ id: "1", url: "u" }) })).rejects.toThrow();
  });
});

describe("runCli", () => {
  const makeFetch = (responses: any[]) => {
    let i = 0;
    return async () => {
      const r = responses[i++];
      return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.data, text: async () => JSON.stringify(r.data) } as any;
    };
  };
  it("list", async () => {
    const fetchFn = makeFetch([{ data: { items: [] } }]);
    const out: string[] = [];
    const code = await runCli(["list", "--json"], { fetchFn, env: { BLOG_API_KEY: "k" }, stdout: (s) => out.push(s) });
    expect(code).toBe(0);
  });
  it("get", async () => {
    const fetchFn = makeFetch([{ data: { id: "1" } }]);
    const out: string[] = [];
    const code = await runCli(["get", "1"], { fetchFn, env: { BLOG_API_KEY: "k" }, stdout: (s) => out.push(s) });
    expect(code).toBe(0);
  });
  it("create", async () => {
    const fetchFn = makeFetch([{ data: { id: "m1", url: "http://u/1" } }, { data: { id: "a1", seo_warnings: [] } }]);
    const out: string[] = [];
    const err: string[] = [];
    const readFile = (_p: string) => new TextEncoder().encode("---\ntitle: T\nlocale: en\n---\nhi");
    const code = await runCli(["create", "f.md"], { fetchFn, env: { BLOG_API_KEY: "k" }, readFile, stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
    expect(code).toBe(0);
  });
  it("update", async () => {
    const fetchFn = makeFetch([{ data: { id: "a1" } }]);
    const readFile = (_p: string) => new TextEncoder().encode("---\ntitle: T\nlocale: en\n---\nhi");
    const code = await runCli(["update", "a1", "f.md"], { fetchFn, env: { BLOG_API_KEY: "k" }, readFile });
    expect(code).toBe(0);
  });
  it("publish", async () => {
    const fetchFn = makeFetch([{ data: { id: "a1" } }]);
    const code = await runCli(["publish", "a1", "--at", "2026-01-01T00:00:00Z"], { fetchFn, env: { BLOG_API_KEY: "k" } });
    expect(code).toBe(0);
  });
  it("unpublish", async () => {
    const fetchFn = makeFetch([{ data: { id: "a1" } }]);
    const code = await runCli(["unpublish", "a1"], { fetchFn, env: { BLOG_API_KEY: "k" } });
    expect(code).toBe(0);
  });
  it("delete", async () => {
    const fetchFn = makeFetch([{ data: {} }]);
    const code = await runCli(["delete", "a1"], { fetchFn, env: { BLOG_API_KEY: "k" } });
    expect(code).toBe(0);
  });
  it("media upload", async () => {
    const fetchFn = makeFetch([{ data: { id: "m1", url: "u" } }]);
    const readFile = (_p: string) => new Uint8Array([1, 2, 3]);
    const code = await runCli(["media", "upload", "f.png", "--alt", "alt"], { fetchFn, env: { BLOG_API_KEY: "k" }, readFile });
    expect(code).toBe(0);
  });
  it("keys create/list/revoke", async () => {
    const fetchFn = makeFetch([{ data: { id: "k1" } }, { data: { items: [] } }, { data: {} }]);
    const code1 = await runCli(["keys", "create", "--name", "n", "--scopes", "read,write"], { fetchFn, env: { BLOG_API_KEY: "k" } });
    const code2 = await runCli(["keys", "list"], { fetchFn, env: { BLOG_API_KEY: "k" } });
    const code3 = await runCli(["keys", "revoke", "k1"], { fetchFn, env: { BLOG_API_KEY: "k" } });
    expect(code1).toBe(0);
    expect(code2).toBe(0);
    expect(code3).toBe(0);
  });
  it("cover", async () => {
    const fetchFn = makeFetch([{ data: { media: { url: "http://x/cover.png" }, article: { id: "a1" }, seo_warnings: [{ code: "cover_missing" }] } }]);
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["cover", "a1", "--prompt", "p", "--alt", "alt", "--if-match", "3"], { fetchFn, env: { BLOG_API_KEY: "k" }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
    expect(code).toBe(0);
    const data = JSON.parse(out.join(""));
    expect(data.media.url).toBe("http://x/cover.png");
    expect(err.join("")).toContain("cover_missing");
  });
});