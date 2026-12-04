import { ApiError } from "./errors";
import type { Article, MediaRecord } from "../content/types";

export function articleEtag(version: number): string {
  return `"v${version}"`;
}

export function parseExpectedVersion(request: Request, bodyVersion?: unknown): number | undefined {
  const header = request.headers.get("if-match");
  let fromHeader: number | undefined;
  if (header !== null && header.trim() !== "") {
    const raw = header.trim();
    const candidates = [raw, raw.replace(/^W\//i, "")].map((s) => s.replace(/^"|"$/g, ""));
    let v: string | undefined;
    for (const c of candidates) {
      const m = c.match(/^v?(\d+)$/i);
      if (m) { v = m[1]; break; }
    }
    if (v === undefined) throw new ApiError(400, "bad_request", "Malformed If-Match header");
    fromHeader = parseInt(v, 10);
  }
  let fromBody: number | undefined;
  if (bodyVersion !== undefined && bodyVersion !== null) {
    if (typeof bodyVersion !== "number" || !Number.isInteger(bodyVersion)) {
      throw new ApiError(400, "bad_request", "Malformed body version");
    }
    fromBody = bodyVersion;
  }
  if (fromHeader !== undefined && fromBody !== undefined && fromHeader !== fromBody) {
    throw new ApiError(400, "bad_request", "If-Match and body version disagree");
  }
  return fromHeader ?? fromBody;
}

export function jsonResponse(data: unknown, init?: { status?: number; headers?: Record<string, string> }): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    ...(init?.headers ?? {}),
  };
  return new Response(JSON.stringify(data), { status: init?.status ?? 200, headers });
}

export async function parseJsonBody<T>(request: Request, maxBytes: number = 1_200_000): Promise<T> {
  const len = request.headers.get("content-length");
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new ApiError(413, "too_large", "Request body too large");
  if (len && parseInt(len, 10) > maxBytes) throw new ApiError(413, "too_large", "Request body too large");
  const text = new TextDecoder().decode(buf);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(400, "bad_request", "Invalid JSON body");
  }
}

const rateWindows = new Map<string, { count: number; resetAt: number }>();

export function resetRateLimits(): void {
  rateWindows.clear();
}

export function checkWriteRateLimit(keyId: string, limitPerMin?: number, nowMs?: number): void {
  const limit = limitPerMin ?? 120;
  if (limit <= 0) return;
  const now = nowMs ?? Date.now();
  const windowMs = 60_000;
  const entry = rateWindows.get(keyId);
  if (!entry || now >= entry.resetAt) {
    rateWindows.set(keyId, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (entry.count >= limit) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    throw new ApiError(429, "rate_limited", "Rate limit exceeded", { retry_after: retryAfter > 0 ? retryAfter : 1 });
  }
  entry.count += 1;
}

export function serializeArticle(article: Article, siteUrl: string): Record<string, unknown> {
  return {
    id: article.id,
    translation_key: article.translationKey,
    locale: article.locale,
    slug: article.slug,
    title: article.title,
    description: article.description,
    body_markdown: article.bodyMarkdown,
    cover_media_id: article.coverMediaId,
    author: article.author,
    seo_title: article.seoTitle,
    seo_description: article.seoDescription,
    focus_keyword: article.focusKeyword,
    og_image_media_id: article.ogImageMediaId,
    noindex: article.noindex,
    status: article.status,
    published_at: article.publishedAt,
    version: article.version,
    created_at: article.createdAt,
    updated_at: article.updatedAt,
    tags: article.tags,
    preview_url: article.status === "draft" ? `${siteUrl}/preview/${article.previewToken}` : null,
    url: `${siteUrl}/${article.locale}/blog/${encodeURIComponent(article.slug)}`,
  };
}


export function serializeMedia(m: MediaRecord): Record<string, unknown> {
  return {
    id: m.id,
    sha256: m.sha256,
    r2_key: m.r2Key,
    url: m.url,
    mime: m.mime,
    size_bytes: m.sizeBytes,
    width: m.width,
    height: m.height,
    alt: m.alt,
    source_url: m.sourceUrl,
    created_at: m.createdAt,
    unreferenced_since: m.unreferencedSince,
  };
}
