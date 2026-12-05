import { describe, it, expect } from "vitest";
import { parseMarkdownFile, findLocalImages, rewriteLocalImages, runCli } from "../scripts/blog";
import { parseFrameSize, findChromeBinary, renderHtmlFrame } from "../scripts/render-frame";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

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
  it("cover --legacy-ai sends the one-shot POST", async () => {
    const fetchFn = makeFetch([{ data: { media: { url: "http://x/cover.png" }, article: { id: "a1" }, seo_warnings: [{ code: "cover_missing" }] } }]);
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["cover", "a1", "--legacy-ai", "--prompt", "p", "--alt", "alt", "--if-match", "3"], { fetchFn, env: { BLOG_API_KEY: "k" }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
    expect(code).toBe(0);
    const data = JSON.parse(out.join(""));
    expect(data.media.url).toBe("http://x/cover.png");
    expect(err.join("")).toContain("cover_missing");
  });
});
import { describe as D, it as I, expect as E } from "vitest";

D("parseFrameSize", () => {
  I("valid", () => {
    E(parseFrameSize("1200x630")).toEqual({ width: 1200, height: 630 });
    E(parseFrameSize("1600x900")).toEqual({ width: 1600, height: 900 });
    E(parseFrameSize("1200X630")).toEqual({ width: 1200, height: 630 });
  });
  I("invalid format", () => {
    E(() => parseFrameSize("abc")).toThrow();
    E(() => parseFrameSize("1200")).toThrow();
  });
  I("out of range", () => {
    E(() => parseFrameSize("100x100")).toThrow();
    E(() => parseFrameSize("5000x5000")).toThrow();
  });
});

D("findChromeBinary", () => {
  I("explicit path", () => {
    const exists = (p: string) => p === "/chrome";
    E(findChromeBinary({ chromePath: "/chrome", exists })).toBe("/chrome");
  });
  I("env CHROME_PATH", () => {
    const exists = (p: string) => p === "/envchrome";
    E(findChromeBinary({ env: { CHROME_PATH: "/envchrome" }, exists })).toBe("/envchrome");
  });
  I("throws when explicit missing", () => {
    const exists = () => false;
    E(() => findChromeBinary({ chromePath: "/missing", exists })).toThrow();
  });
  I("macOS candidate", () => {
    const exists = (p: string) => p === "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    E(findChromeBinary({ exists, env: { PATH: "" } })).toContain("Google Chrome");
  });
  I("PATH candidate", () => {
    const exists = (p: string) => p === "/usr/local/bin/chromium";
    E(findChromeBinary({ env: { PATH: "/usr/local/bin" }, exists })).toBe("/usr/local/bin/chromium");
  });
  I("null when none", () => {
    const exists = () => false;
    E(findChromeBinary({ exists, env: { PATH: "" } })).toBeNull();
  });
});

D("renderHtmlFrame", () => {
  I("throws missing browser", () => {
    const exists = (p: string) => p === "frame.html";
    E(() => renderHtmlFrame({ framePath: "frame.html", outPath: "out.png", width: 1200, height: 630, exists, env: { PATH: "" } })).toThrow(/Chrome\/Chromium binary not found/);
  });
  I("throws missing frame", () => {
    const exists = () => false;
    E(() => renderHtmlFrame({ framePath: "missing.html", outPath: "out.png", width: 1200, height: 630, exists, chromePath: "/chrome" })).toThrow(/Frame file not found/);
  });
  I("args and cleanup", () => {
    const tmp = os.tmpdir();
    const out = path.join(fs.mkdtempSync(path.join(tmp, "blog-render-args-")), "out.png");
    let captured: string[] = [];
    let userDataDir = "";
    const exists = () => true;
    const runProcess = (_bin: string, args: string[]) => {
      captured = args;
      userDataDir = args.find((a) => a.startsWith("--user-data-dir="))!.split("=")[1]!;
      return { status: 0 };
    };
    renderHtmlFrame({ framePath: "frame.html", outPath: out, width: 1200, height: 630, chromePath: "/chrome", exists, runProcess });
    E(captured).toContain("--headless=new");
    E(captured).toContain("--no-first-run");
    E(captured).toContain("--no-default-browser-check");
    E(captured).toContain("--disable-extensions");
    E(captured.some((a) => a.startsWith("--user-data-dir=") && a.split("=")[1]!.startsWith(tmp))).toBe(true);
    E(captured).toContain("--window-size=1200,630");
    E(captured.some((a) => a.startsWith("--screenshot="))).toBe(true);
    E(fs.existsSync(userDataDir)).toBe(false);
  });
  I("cleanup on failure", () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "blog-render-fail-")), "out.png");
    const exists = (p: string) => !String(p).endsWith("out.png");
    let userDataDir = "";
    const runProcess = (_bin: string, args: string[]) => {
      userDataDir = args.find((a) => a.startsWith("--user-data-dir="))!.split("=")[1]!;
      return { status: 1, stderr: "boom" };
    };
    E(() => renderHtmlFrame({ framePath: "frame.html", outPath: out, width: 1200, height: 630, chromePath: "/chrome", exists, runProcess })).toThrow();
    E(fs.existsSync(userDataDir)).toBe(false);
  });
  I("deletes a stale output file before rendering", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-render-out-"));
    const frame = path.join(dir, "frame.html");
    const out = path.join(dir, "out.png");
    fs.writeFileSync(frame, "<html></html>");
    fs.writeFileSync(out, "stale");
    const exists = (p: string) => p === frame || p === "/chrome" || (p === out && fs.existsSync(out));
    const runProcess = () => {
      E(fs.existsSync(out)).toBe(false);
      return { status: 1, stderr: "boom" };
    };
    try {
      E(() => renderHtmlFrame({ framePath: frame, outPath: out, width: 1200, height: 630, chromePath: "/chrome", exists, runProcess })).toThrow(/Chrome render failed/);
      E(fs.existsSync(out)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

D("runCli render", () => {
  const renderFrame = (opts: any) => ({ outPath: "out.png", width: opts.width, height: opts.height, browser: "chrome" });

  I("default sizes", async () => {
    const out: string[] = [];
    let code = await runCli(["render", "frame.html"], { renderFrame, stdout: (s) => out.push(s), env: { BLOG_API_KEY: "k" } });
    E(code).toBe(0);
    E(JSON.parse(out.join("")).width).toBe(1600);
    E(JSON.parse(out.join("")).height).toBe(900);

    const out2: string[] = [];
    code = await runCli(["render", "frame.html", "--cover", "a1", "--alt", "alt"], {
      renderFrame,
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ id: "a1", og_image_media_id: null }), text: async () => "{}" }) as any,
      readFile: () => new Uint8Array([1, 2, 3]),
      stdout: (s) => out2.push(s),
      env: { BLOG_API_KEY: "k" },
    });
    E(code).toBe(0);
    const parsed = JSON.parse(out2.join(""));
    E(parsed.width).toBe(1200);
    E(parsed.height).toBe(630);
  });

  I("local render prints out/width/height", async () => {
    const out: string[] = [];
    const code = await runCli(["render", "frame.html"], { renderFrame, stdout: (s) => out.push(s), env: { BLOG_API_KEY: "k" } });
    E(code).toBe(0);
    const data = JSON.parse(out.join(""));
    E(data.out).toBe("out.png");
    E(data.width).toBe(1600);
    E(data.height).toBe(900);
  });

  I("--upload requires --alt", async () => {
    const code = await runCli(["render", "frame.html", "--upload"], { renderFrame, env: { BLOG_API_KEY: "k" } });
    E(code).toBe(1);
  });

  I("--upload with --alt uploads", async () => {
    const out: string[] = [];
    const fetchFn = async () => ({ ok: true, status: 200, json: async () => ({ id: "m1", url: "http://media/u" }), text: async () => "{}" }) as any;
    const code = await runCli(["render", "frame.html", "--upload", "--alt", "alt"], {
      renderFrame,
      fetchFn: fetchFn as any,
      readFile: () => new Uint8Array([1, 2, 3]),
      stdout: (s) => out.push(s),
      env: { BLOG_API_KEY: "k" },
    });
    E(code).toBe(0);
    const data = JSON.parse(out.join(""));
    E(data.media.url).toBe("http://media/u");
  });

  I("--cover requires --alt", async () => {
    const code = await runCli(["render", "frame.html", "--cover", "a1"], { renderFrame, env: { BLOG_API_KEY: "k" } });
    E(code).toBe(1);
  });

  I("--cover uploads, gets, patches, forwards if-match, prints seo_warnings", async () => {
    const calls: any[] = [];
    const fetchFn = (async (url: string, init?: any) => {
      calls.push({ url, init });
      if (url.includes("/media")) return { ok: true, status: 200, json: async () => ({ id: "m1", url: "http://media/u" }), text: async () => "{}" } as any;
      if (!init?.method || init?.method === "GET") return { ok: true, status: 200, json: async () => ({ id: "a1", og_image_media_id: null, version: 9 }), text: async () => "{}" } as any;
      return { ok: true, status: 200, json: async () => ({ id: "a1", seo_warnings: ["cover_missing"] }), text: async () => "{}" } as any;
    }) as any;
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["render", "frame.html", "--cover", "a1", "--alt", "alt", "--if-match", "7"], {
      renderFrame,
      fetchFn: fetchFn as any,
      readFile: () => new Uint8Array([1, 2, 3]),
      stdout: (s) => out.push(s),
      stderr: (s) => err.push(s),
      env: { BLOG_API_KEY: "k" },
    });
    E(code).toBe(0);
    const patchCall = calls.find((c) => c.init?.method === "PATCH");
    const body = JSON.parse(patchCall.init.body);
    E(body.cover_media_id).toBe("m1");
    E(body.og_image_media_id).toBe("m1");
    E(patchCall.init.headers["If-Match"]).toBe("7");
    E(err.join("")).toContain("cover_missing");
    const data = JSON.parse(out.join(""));
    E(data.seo_warnings).toEqual(["cover_missing"]);
  });

  I("--cover preserves existing og_image_media_id", async () => {
    const calls: any[] = [];
    const fetchFn = (async (url: string, init?: any) => {
      calls.push({ url, init });
      if (url.includes("/media")) return { ok: true, status: 200, json: async () => ({ id: "m1", url: "http://media/u" }), text: async () => "{}" } as any;
      if (!init?.method || init?.method === "GET") return { ok: true, status: 200, json: async () => ({ id: "a1", og_image_media_id: "existing" }), text: async () => "{}" } as any;
      return { ok: true, status: 200, json: async () => ({ id: "a1", seo_warnings: [] }), text: async () => "{}" } as any;
    }) as any;
    const out: string[] = [];
    const code = await runCli(["render", "frame.html", "--cover", "a1", "--alt", "alt"], {
      renderFrame,
      fetchFn: fetchFn as any,
      readFile: () => new Uint8Array([1, 2, 3]),
      stdout: (s) => out.push(s),
      env: { BLOG_API_KEY: "k" },
    });
    E(code).toBe(0);
    const patchCall = calls.find((c) => c.init?.method === "PATCH");
    const body = JSON.parse(patchCall.init.body);
    E(body.cover_media_id).toBe("m1");
    E(body.og_image_media_id).toBeUndefined();
    E(patchCall.init.headers["If-Match"]).toBeUndefined();
  });

  I("--cover without --if-match sends the fetched article version", async () => {
    const calls: any[] = [];
    const fetchFn = (async (url: string, init?: any) => {
      calls.push({ url, init });
      if (url.includes("/media")) return { ok: true, status: 200, json: async () => ({ id: "m1", url: "http://media/u" }), text: async () => "{}" } as any;
      if (!init?.method || init?.method === "GET") return { ok: true, status: 200, json: async () => ({ id: "a1", og_image_media_id: null, version: 4 }), text: async () => "{}" } as any;
      return { ok: true, status: 200, json: async () => ({ id: "a1", version: 5, seo_warnings: [] }), text: async () => "{}" } as any;
    }) as any;
    const code = await runCli(["render", "frame.html", "--cover", "a1", "--alt", "alt"], {
      renderFrame,
      fetchFn: fetchFn as any,
      readFile: () => new Uint8Array([1, 2, 3]),
      env: { BLOG_API_KEY: "k" },
    });
    E(code).toBe(0);
    const patchCall = calls.find((c) => c.init?.method === "PATCH");
    E(patchCall.init.headers["If-Match"]).toBe("4");
  });
});
