import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCoverLogo, ogFollowsCover, runCli } from "../scripts/blog";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

interface Call { method: string; path: string; ifMatch: string | null; body: unknown }

function harness(options: { backgroundStatus?: number; ogImage?: string | null; cover?: string | null } = {}) {
  const calls: Call[] = [];
  const frames: string[] = [];
  const fetchFn = (async (url: string | URL, init: RequestInit = {}) => {
    const request = new Request(url, init);
    const p = new URL(request.url).pathname;
    const body = init.body instanceof FormData ? "form" : init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: request.method, path: p, ifMatch: request.headers.get("If-Match"), body });
    if (request.method === "GET" && p === "/api/v1/articles/a1") {
      return Response.json({
        id: "a1", slug: "rust-now", locale: "vi", title: "Vì sao <Rust> & an toàn?", tags: ["rust"], version: 7,
        url: "https://blog.example/vi/blog/rust-now",
        cover_media_id: options.cover ?? null, og_image_media_id: options.ogImage ?? null,
      });
    }
    if (request.method === "POST" && p === "/api/v1/articles/a1/cover") {
      if (options.backgroundStatus && options.backgroundStatus !== 200) {
        return Response.json({ error: { code: "ai_unavailable" } }, { status: options.backgroundStatus });
      }
      return Response.json({ media: { id: "bg1", url: "/media/bg.png" }, deduplicated: false, attached: false });
    }
    if (request.method === "GET" && p === "/media/bg.png") return new Response(PNG_BYTES);
    if (request.method === "POST" && p === "/api/v1/media") return Response.json({ id: "m1", url: "/media/cover.png" }, { status: 201 });
    if (request.method === "PATCH" && p === "/api/v1/articles/a1") return Response.json({ id: "a1", cover_media_id: "m1", seo_warnings: [] });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  const renderFrame = (opts: { framePath: string; outPath: string; width: number; height: number }) => {
    frames.push(fs.readFileSync(opts.framePath, "utf8"));
    fs.writeFileSync(opts.outPath, PNG_BYTES);
    return { outPath: opts.outPath, width: opts.width, height: opts.height, browser: "chrome" };
  };
  return { calls, frames, fetchFn, renderFrame };
}

const env = { BLOG_URL: "http://localhost:4321", BLOG_API_KEY: "test-key" };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cover-test-"));
const readFile = () => PNG_BYTES;

describe("blog cover (composite)", () => {
  it("composes AI background + HTML frame, uploads, and patches with the fetched version", async () => {
    const dir = tmp();
    const h = harness();
    let out = "";
    let err = "";
    const code = await runCli(["cover", "a1", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, readFile,
      stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
    });
    expect(err).not.toMatch(/gradient|monogram|HTTP/);
    expect(code).toBe(0);
    expect(h.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /api/v1/articles/a1",
      "POST /api/v1/articles/a1/cover",
      "GET /media/bg.png",
      "POST /api/v1/media",
      "PATCH /api/v1/articles/a1",
    ]);
    expect(h.calls[1]!.body).toEqual({ mode: "background" });
    expect(h.calls[1]!.ifMatch).toBeNull();
    expect(h.calls[4]!.ifMatch).toBe("7");
    expect(h.calls[4]!.body).toEqual({ cover_media_id: "m1", og_image_media_id: "m1" });
    const frame = h.frames[0]!;
    expect(frame).toContain("Vì sao &lt;Rust&gt; &amp; an toàn?");
    expect(frame).toContain('lang="vi"');
    expect(frame).toContain("blog.example/vi/blog");
    expect(frame).toContain("data:image/png;base64,");
    expect(frame).not.toContain('bg-fallback"');
    expect(JSON.parse(out)).toMatchObject({ out: path.join(dir, "c.png"), media: { id: "m1" }, background: { id: "bg1" } });
  });

  it("forwards --prompt and an explicit --if-match", async () => {
    const dir = tmp();
    const h = harness();
    const code = await runCli(["cover", "a1", "--prompt", "calm waves", "--if-match", "9", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, readFile, stdout: () => {}, stderr: () => {},
    });
    expect(code).toBe(0);
    expect(h.calls[1]!.body).toEqual({ mode: "background", prompt: "calm waves" });
    expect(h.calls.at(-1)!.ifMatch).toBe("9");
  });

  it("--no-ai skips Workers AI, keeps a custom og image, and --dry-run makes no writes", async () => {
    const dir = tmp();
    const h = harness({ ogImage: "og-custom", cover: "old-cover" });
    expect(await runCli(["cover", "a1", "--no-ai", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, readFile, stdout: () => {}, stderr: () => {},
    })).toBe(0);
    expect(h.calls.some((c) => c.path.endsWith("/cover"))).toBe(false);
    expect(h.calls.at(-1)!.body).toEqual({ cover_media_id: "m1" });
    expect(h.frames[0]).toContain("bg-fallback");

    const dry = harness();
    let out = "";
    expect(await runCli(["cover", "a1", "--dry-run", "--out", path.join(dir, "d.png")], {
      env, fetchFn: dry.fetchFn, renderFrame: dry.renderFrame as never, readFile, stdout: (s) => { out += s; }, stderr: () => {},
    })).toBe(0);
    expect(dry.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
    expect(JSON.parse(out)).toMatchObject({ dry_run: true, background: { id: "bg1" } });
  });

  it("replaces an OG image that only copied the old cover", async () => {
    const dir = tmp();
    const h = harness({ ogImage: "old-cover", cover: "old-cover" });
    expect(await runCli(["cover", "a1", "--no-ai", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, readFile, stdout: () => {}, stderr: () => {},
    })).toBe(0);
    expect(h.calls.at(-1)!.body).toEqual({ cover_media_id: "m1", og_image_media_id: "m1" });
  });

  it("falls back to the gradient when Workers AI returns 503, but fails on other errors", async () => {
    const dir = tmp();
    const h = harness({ backgroundStatus: 503 });
    let err = "";
    expect(await runCli(["cover", "a1", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, readFile, stdout: () => {}, stderr: (s) => { err += s; },
    })).toBe(0);
    expect(err).toContain("gradient fallback");
    expect(h.frames[0]).toContain("bg-fallback");

    const denied = harness({ backgroundStatus: 429 });
    expect(await runCli(["cover", "a1", "--out", path.join(dir, "d.png")], {
      env, fetchFn: denied.fetchFn, renderFrame: denied.renderFrame as never, readFile, stdout: () => {}, stderr: () => {},
    })).toBe(1);
    expect(denied.frames).toHaveLength(0);
    expect(denied.calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("--template fills placeholders with escaped values", async () => {
    const dir = tmp();
    const h = harness();
    const template = new TextEncoder().encode('<h1>{{ title }}</h1><p>{{eyebrow}}</p><img src="{{logo}}"><i>{{background}}</i>');
    const code = await runCli(["cover", "a1", "--no-ai", "--dry-run", "--template", "t.html", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, stdout: () => {}, stderr: () => {},
      readFile: (p) => (p.endsWith("t.html") ? template : PNG_BYTES),
      cwd: dir,
    });
    expect(code).toBe(0);
    expect(h.frames[0]).toBe('<h1>Vì sao &lt;Rust&gt; &amp; an toàn?</h1><p>rust</p><img src=""><i></i>');
  });

  it("fails when the article cannot be fetched", async () => {
    const dir = tmp();
    const h = harness();
    const code = await runCli(["cover", "missing", "--no-ai", "--out", path.join(dir, "c.png")], {
      env, fetchFn: h.fetchFn, renderFrame: h.renderFrame as never, readFile, stdout: () => {}, stderr: () => {},
    });
    expect(code).toBe(1);
    expect(h.frames).toHaveLength(0);
  });
});

describe("ogFollowsCover", () => {
  it("is true only when the OG image is empty or a copy of the old cover", () => {
    expect(ogFollowsCover({ og_image_media_id: null, cover_media_id: "old" })).toBe(true);
    expect(ogFollowsCover({ og_image_media_id: "old", cover_media_id: "old" })).toBe(true);
    expect(ogFollowsCover({ og_image_media_id: "custom", cover_media_id: "old" })).toBe(false);
    expect(ogFollowsCover(undefined)).toBe(true);
  });
});

describe("loadCoverLogo", () => {
  const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
  const unusedFetch = (async () => { throw new Error("no network"); }) as typeof fetch;

  it("returns null without a logo and reads /public paths as data URIs", async () => {
    const warnings: string[] = [];
    const deps = { readFile: (p: string) => { expect(p.endsWith("/public/logo.svg")).toBe(true); return svg; }, fetchFn: unusedFetch, warn: (m: string) => warnings.push(m) };
    expect(await loadCoverLogo(null, deps)).toBeNull();
    expect(await loadCoverLogo("/logo.svg", deps)).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(warnings).toEqual([]);
  });

  it("warns and falls back to the mark on unreadable or unsupported logos", async () => {
    const warnings: string[] = [];
    const deps = { readFile: () => { throw new Error("ENOENT"); }, fetchFn: unusedFetch, warn: (m: string) => warnings.push(m) };
    expect(await loadCoverLogo("/missing.png", deps)).toBeNull();
    expect(await loadCoverLogo("relative.png", deps)).toBeNull();
    expect(await loadCoverLogo("https://cdn.example/logo.png", deps)).toBeNull();
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain("monogram");
  });
});
