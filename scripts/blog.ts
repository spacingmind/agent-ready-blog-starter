import { readFileSync } from "node:fs";
import { DEFAULT_COVER_SIZE, DEFAULT_ILLUSTRATION_SIZE, defaultOutPath, parseFrameSize, renderHtmlFrame } from "./render-frame";

export function parseMarkdownFile(raw: string): { meta: Record<string, unknown>; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta: Record<string, unknown> = {};
  const lines = (m[1] ?? "").split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === "") { i++; continue; }
    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) { i++; continue; }
    const key = kv[1]!;
    let val = (kv[2] ?? "").trim();
    if (val === "") {
      // multi-line list
      const items: unknown[] = [];
      i++;
      while (i < lines.length && /^\s*-\s+/.test(lines[i]!)) {
        items.push(parseScalar(lines[i]!.replace(/^\s*-\s+/, "").trim()));
        i++;
      }
      meta[key] = items;
      continue;
    }
    if (val.startsWith("[") && val.endsWith("]")) {
      meta[key] = val.slice(1, -1).split(",").map((s) => parseScalar(s.trim())).filter((x) => x !== "");
      i++;
      continue;
    }
    meta[key] = parseScalar(val);
    i++;
  }
  return { meta, body: (m[2] ?? "").trim() + "\n" };
}

function parseScalar(v: string): unknown {
  if (v === "true") return true;
  if (v === "false") return false;
  if (v === "null" || v === "") return null;
  const q = v.match(/^"(.*)"$/) || v.match(/^'(.*)'$/);
  if (q) return q[1];
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

export function findLocalImages(body: string): Array<{ fullMatch: string; alt: string; rawPath: string; title?: string }> {
  const out: Array<{ fullMatch: string; alt: string; rawPath: string; title?: string }> = [];
  const re = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const rawPath = m[2]!;
    if (rawPath.startsWith("http://") || rawPath.startsWith("https://") || rawPath.startsWith("/") || rawPath.startsWith("data:") || rawPath.startsWith("#")) continue;
    const item: { fullMatch: string; alt: string; rawPath: string; title?: string } = { fullMatch: m[0], alt: m[1]!, rawPath };
    if (m[3]) item.title = m[3];
    out.push(item);
  }
  return out;
}

export async function rewriteLocalImages(opts: { baseDir: string; meta: Record<string, unknown>; body: string; uploadFile: (filePath: string, alt: string) => Promise<{ id: string; url: string }> }): Promise<{ meta: Record<string, unknown>; body: string; uploadedCount: number }> {
  const meta = { ...opts.meta };
  let body = opts.body;
  let uploadedCount = 0;
  const cache = new Map<string, { id: string; url: string }>();
  const isLocal = (p: unknown) => typeof p === "string" && !p.startsWith("http://") && !p.startsWith("https://") && !p.startsWith("/") && !p.startsWith("data:") && !p.startsWith("#");
  const upload = async (resolvedPath: string, alt: string) => {
    const key = resolvedPath + "\u0000" + alt;
    if (cache.has(key)) return cache.get(key)!;
    const r = await opts.uploadFile(resolvedPath, alt);
    cache.set(key, r);
    uploadedCount++;
    return r;
  };
  if (isLocal(meta.cover)) {
    const alt = String(meta.cover_alt ?? meta.title ?? "Cover image");
    const resolved = (opts.baseDir.replace(/\/$/, "") + "/" + meta.cover).replace(/\/\.\//g, "/");
    const r = await upload(resolved, alt);
    meta.cover_media_id = r.id;
    delete meta.cover;
  }
  if (isLocal(meta.og_image)) {
    const alt = String(meta.og_image_alt ?? meta.title ?? "Open Graph image");
    const resolved = (opts.baseDir.replace(/\/$/, "") + "/" + meta.og_image).replace(/\/\.\//g, "/");
    const r = await upload(resolved, alt);
    meta.og_image_media_id = r.id;
    delete meta.og_image;
  }
  const imgs = findLocalImages(body);
  for (const img of imgs) {
    if (!img.alt.trim()) throw new Error("alt text is required for local images");
    const resolved = (opts.baseDir.replace(/\/$/, "") + "/" + img.rawPath).replace(/\/\.\//g, "/");
    const r = await upload(resolved, img.alt);
    body = body.replace(img.fullMatch, `![${img.alt}](${r.url}${img.title ? ` "${img.title}"` : ""})`);
  }
  return { meta, body, uploadedCount };
}

export async function runCli(argv: string[], deps?: { fetchFn?: typeof fetch; env?: Record<string, string | undefined>; readFile?: (p: string) => Uint8Array; cwd?: string; stdout?: (s: string) => void; stderr?: (s: string) => void; renderFrame?: typeof renderHtmlFrame }): Promise<number> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const env = deps?.env ?? process.env;
  const stdout = deps?.stdout ?? ((s: string) => process.stdout.write(s));
  const stderr = deps?.stderr ?? ((s: string) => process.stderr.write(s));
  const _cwd = deps?.cwd ?? process.cwd();
  void _cwd;
  const readFile = deps?.readFile ?? ((p: string) => readFileSync(p));
  const renderFrame = deps?.renderFrame ?? renderHtmlFrame;
  let url = env.BLOG_URL ?? "http://localhost:4321";
  let key = env.BLOG_API_KEY ?? "";
  const args = [...argv];
  // flags
  const takeFlag = (name: string) => {
    const i = args.indexOf(name);
    if (i >= 0) { const v = args[i + 1]; args.splice(i, 2); return v; }
    return undefined;
  };
  const urlFlag = takeFlag("--url");
  if (urlFlag) url = urlFlag;
  const keyFlag = takeFlag("--key");
  if (keyFlag) key = keyFlag;
  // remove --json
  for (let i = args.length - 1; i >= 0; i--) if (args[i] === "--json") args.splice(i, 1);

  const api = (path: string) => url.replace(/\/$/, "") + path;
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };

  const cmd = args[0];
  if (!cmd || cmd === "help" || cmd === "--help") {
    stdout("blog CLI\n");
    return 0;
  }

  try {
    if (cmd === "list") {
      const params = new URLSearchParams();
      const locale = takeFlag("--locale"); if (locale) params.set("locale", locale);
      const status = takeFlag("--status"); if (status) params.set("status", status);
      const tag = takeFlag("--tag"); if (tag) params.set("tag", tag);
      const q = takeFlag("--q"); if (q) params.set("q", q);
      const limit = takeFlag("--limit"); if (limit) params.set("limit", limit);
      const cursor = takeFlag("--cursor"); if (cursor) params.set("cursor", cursor);
      const res = await fetchFn(api("/api/v1/articles?" + params.toString()), { headers });
      const data = await res.json();
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "get") {
      const id = args[1];
      const res = await fetchFn(api(`/api/v1/articles/${id}`), { headers });
      const data = await res.json();
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "create") {
      const file = args[1];
      const raw = new TextDecoder().decode(readFile(file!));
      const { meta, body } = parseMarkdownFile(raw);
      const baseDir = file!.replace(/[^/\\]*$/, "");
      const uploadFile = async (filePath: string, alt: string) => {
        const bytes = readFile(filePath);
        const form = new FormData();
        const blob = new Blob([bytes as BlobPart]);
        form.append("file", blob, filePath.split("/").pop()!);
        form.append("alt", alt);
        const res = await fetchFn(api("/api/v1/media"), { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
        if (!res.ok) throw new Error(`upload failed: ${res.status} ${await res.text()}`);
        const data: any = await res.json();
        return { id: data.id, url: data.url };
      };
      const rw = await rewriteLocalImages({ baseDir, meta, body, uploadFile });
      const id = takeFlag("--id");
      const payload: any = { ...rw.meta, body_markdown: rw.body };
      const method = id ? "PUT" : "POST";
      const path = id ? `/api/v1/articles/${id}` : "/api/v1/articles";
      const res = await fetchFn(api(path), { method, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data: any = await res.json();
      if (data?.seo_warnings) stderr(JSON.stringify(data.seo_warnings) + "\n");
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "update") {
      const id = args[1];
      const file = args[2];
      const raw = new TextDecoder().decode(readFile(file!));
      const { meta, body } = parseMarkdownFile(raw);
      const baseDir = file!.replace(/[^/\\]*$/, "");
      const uploadFile = async (filePath: string, alt: string) => {
        const bytes = readFile(filePath);
        const form = new FormData();
        const blob = new Blob([bytes as BlobPart]);
        form.append("file", blob, filePath.split("/").pop()!);
        form.append("alt", alt);
        const res = await fetchFn(api("/api/v1/media"), { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
        if (!res.ok) throw new Error(`upload failed: ${res.status} ${await res.text()}`);
        const data: any = await res.json();
        return { id: data.id, url: data.url };
      };
      const rw = await rewriteLocalImages({ baseDir, meta, body, uploadFile });
      const ifMatch = takeFlag("--if-match");
      const h: Record<string, string> = { ...headers, "Content-Type": "application/json" };
      if (ifMatch) h["If-Match"] = ifMatch;
      const payload: any = { ...rw.meta, body_markdown: rw.body };
      const res = await fetchFn(api(`/api/v1/articles/${id}`), { method: "PATCH", headers: h, body: JSON.stringify(payload) });
      const data: any = await res.json();
      if (data?.seo_warnings) stderr(JSON.stringify(data.seo_warnings) + "\n");
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "publish") {
      const id = args[1];
      const at = takeFlag("--at");
      const ifMatch = takeFlag("--if-match");
      const h: Record<string, string> = { ...headers, "Content-Type": "application/json" };
      if (ifMatch) h["If-Match"] = ifMatch;
      const body = at ? JSON.stringify({ published_at: at }) : JSON.stringify({});
      const res = await fetchFn(api(`/api/v1/articles/${id}/publish`), { method: "POST", headers: h, body });
      const data = await res.json();
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "unpublish") {
      const id = args[1];
      const ifMatch = takeFlag("--if-match");
      const h: Record<string, string> = { ...headers };
      if (ifMatch) h["If-Match"] = ifMatch;
      const res = await fetchFn(api(`/api/v1/articles/${id}/unpublish`), { method: "POST", headers: h });
      const data = await res.json();
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "delete") {
      const id = args[1];
      const hard = args.includes("--hard");
      const ifMatch = takeFlag("--if-match");
      const h: Record<string, string> = { ...headers };
      if (ifMatch) h["If-Match"] = ifMatch;
      const params = hard ? "?hard=true" : "";
      const res = await fetchFn(api(`/api/v1/articles/${id}${params}`), { method: "DELETE", headers: h });
      stdout(res.ok ? "deleted\n" : (await res.text()) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "media") {
      const sub = args[1];
      if (sub === "list") {
        const res = await fetchFn(api("/api/v1/media"), { headers });
        const data = await res.json();
        stdout(JSON.stringify(data, null, 2) + "\n");
        return res.ok ? 0 : 1;
      }
      if (sub === "upload") {
        const fileOrUrl = args[2];
        const alt = takeFlag("--alt") ?? "";
        if (fileOrUrl!.startsWith("http://") || fileOrUrl!.startsWith("https://")) {
          const res = await fetchFn(api("/api/v1/media"), { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ source_url: fileOrUrl, alt }) });
          const data = await res.json();
          stdout(JSON.stringify(data, null, 2) + "\n");
          return res.ok ? 0 : 1;
        }
        const bytes = readFile(fileOrUrl!);
        const form = new FormData();
        const blob = new Blob([bytes as BlobPart]);
        form.append("file", blob, fileOrUrl!.split("/").pop()!);
        form.append("alt", alt);
        const res = await fetchFn(api("/api/v1/media"), { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
        const data = await res.json();
        stdout(JSON.stringify(data, null, 2) + "\n");
        return res.ok ? 0 : 1;
      }
      if (sub === "delete") {
        const id = args[2];
        const res = await fetchFn(api(`/api/v1/media/${id}`), { method: "DELETE", headers });
        stdout(res.ok ? "deleted\n" : (await res.text()) + "\n");
        return res.ok ? 0 : 1;
      }
    }
    if (cmd === "cover") {
      const id = args[1];
      const prompt = takeFlag("--prompt");
      const alt = takeFlag("--alt");
      const ifMatch = takeFlag("--if-match");
      const h: Record<string, string> = { ...headers, "Content-Type": "application/json" };
      if (ifMatch) h["If-Match"] = ifMatch;
      const payload: any = {};
      if (prompt !== undefined) payload.prompt = prompt;
      if (alt !== undefined) payload.alt = alt;
      const res = await fetchFn(api(`/api/v1/articles/${id}/cover`), { method: "POST", headers: h, body: JSON.stringify(payload) });
      const data: any = await res.json();
      if (data?.seo_warnings) stderr(JSON.stringify(data.seo_warnings) + "\n");
      stdout(JSON.stringify(data, null, 2) + "\n");
      return res.ok ? 0 : 1;
    }
    if (cmd === "render") {
      const framePath = args[1];
      if (!framePath) throw new Error("Usage: blog render <frame.html> [--size WxH] [--out file.png] [--upload] [--cover <article-id>] [--alt \"...\"] [--if-match <version>] [--chrome <path>]");
      const sizeRaw = takeFlag("--size");
      const outFlag = takeFlag("--out");
      const coverArticleId = takeFlag("--cover");
      const alt = takeFlag("--alt");
      const ifMatch = takeFlag("--if-match");
      const chrome = takeFlag("--chrome");
      const upload = args.includes("--upload");
      for (let i = args.length - 1; i >= 0; i--) if (args[i] === "--upload") args.splice(i, 1);

      const defaultSize = coverArticleId ? DEFAULT_COVER_SIZE : DEFAULT_ILLUSTRATION_SIZE;
      const sizeStr = sizeRaw ?? defaultSize;
      const { width, height } = parseFrameSize(sizeStr);

      if ((upload || !!coverArticleId) && !(alt && alt.trim())) {
        throw new Error("--alt is required when using --upload or --cover");
      }

      const outPath = outFlag ?? defaultOutPath(framePath);

      const rendered = renderFrame({ framePath, outPath, width, height, ...(chrome ? { chromePath: chrome } : {}), env });

      if (!upload && !coverArticleId) {
        stdout(JSON.stringify({ out: rendered.outPath, width: rendered.width, height: rendered.height }, null, 2) + "\n");
        return 0;
      }

      const bytes = readFile(rendered.outPath);
      const form = new FormData();
      const blob = new Blob([bytes as BlobPart]);
      form.append("file", blob, rendered.outPath.split("/").pop()!);
      form.append("alt", (alt ?? "").trim());
      const uploadRes = await fetchFn(api("/api/v1/media"), { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
      if (!uploadRes.ok) {
        stderr((await uploadRes.text()) + "\n");
        return 1;
      }
      const media: any = await uploadRes.json();

      if (upload && !coverArticleId) {
        stdout(JSON.stringify({ out: rendered.outPath, width: rendered.width, height: rendered.height, media }, null, 2) + "\n");
        return 0;
      }

      if (coverArticleId) {
        const getRes = await fetchFn(api(`/api/v1/articles/${coverArticleId}`), { headers });
        if (!getRes.ok) {
          stderr((await getRes.text()) + "\n");
          return 1;
        }
        const existing: any = await getRes.json();
        const patchPayload: any = { cover_media_id: media.id, ...(existing?.og_image_media_id ? {} : { og_image_media_id: media.id }) };
        const h: Record<string, string> = { ...headers, "Content-Type": "application/json" };
        if (ifMatch) h["If-Match"] = ifMatch;
        else if (typeof existing?.version === "number") h["If-Match"] = String(existing.version);
        const patchRes = await fetchFn(api(`/api/v1/articles/${coverArticleId}`), { method: "PATCH", headers: h, body: JSON.stringify(patchPayload) });
        const patched: any = await patchRes.json();
        if (patched?.seo_warnings) stderr(JSON.stringify(patched.seo_warnings) + "\n");
        stdout(JSON.stringify({ out: rendered.outPath, width: rendered.width, height: rendered.height, media, article: patched, seo_warnings: patched?.seo_warnings ?? [] }, null, 2) + "\n");
        return patchRes.ok ? 0 : 1;
      }

      return 0;
    }
    if (cmd === "keys") {
      const sub = args[1];
      if (sub === "list") {
        const res = await fetchFn(api("/api/v1/keys"), { headers });
        const data = await res.json();
        stdout(JSON.stringify(data, null, 2) + "\n");
        return res.ok ? 0 : 1;
      }
      if (sub === "create") {
        const name = takeFlag("--name") ?? "";
        const scopes = (takeFlag("--scopes") ?? "").split(",").filter(Boolean);
        const res = await fetchFn(api("/api/v1/keys"), { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ name, scopes }) });
        const data = await res.json();
        stdout(JSON.stringify(data, null, 2) + "\n");
        return res.ok ? 0 : 1;
      }
      if (sub === "revoke") {
        const id = args[2];
        const res = await fetchFn(api(`/api/v1/keys/${id}`), { method: "DELETE", headers });
        stdout(res.ok ? "revoked\n" : (await res.text()) + "\n");
        return res.ok ? 0 : 1;
      }
    }
    stderr("unknown command\n");
    return 1;
  } catch (e) {
    stderr((e instanceof Error ? e.message : String(e)) + "\n");
    return 1;
  }
}

if ((import.meta as { main?: boolean }).main) {
  runCli(process.argv.slice(2)).then((c) => process.exit(c));
}