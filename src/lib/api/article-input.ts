import { ApiError } from "./errors";
import type { Article, ArticleStatus, CreateArticleInput, PatchArticleInput } from "../content/types";

export function isPubliclyVisible(article: Article, now: Date = new Date()): boolean {
  return (
    article.deletedAt === null &&
    article.status === "published" &&
    article.publishedAt !== null &&
    article.publishedAt <= now.toISOString()
  );
}

export async function parseOptionalJsonBody<T>(request: Request, maxBytes = 65_536): Promise<Partial<T>> {
  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0) return {};
  if (buf.byteLength > maxBytes) throw new ApiError(413, "too_large", "Request body too large");
  const text = new TextDecoder().decode(buf).trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new ApiError(400, "bad_request", "JSON body must be an object");
    }
    return parsed as Partial<T>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, "bad_request", "Invalid JSON body");
  }
}

function asString(v: unknown, field: string): string {
  if (typeof v !== "string") throw new ApiError(422, "validation_failed", `${field} must be a string`, { fields: { [field]: "must be a string" } });
  return v;
}

function asNullableString(v: unknown, field: string): string | null {
  if (v === null) return null;
  return asString(v, field);
}

function asStringArray(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
    throw new ApiError(422, "validation_failed", `${field} must be an array of strings`, { fields: { [field]: "must be an array of strings" } });
  }
  return v as string[];
}

function asStatus(v: unknown): ArticleStatus {
  if (v !== "draft" && v !== "published") {
    throw new ApiError(422, "validation_failed", "status must be 'draft' or 'published'", { fields: { status: "must be draft or published" } });
  }
  return v;
}

export function mapCreateArticleBody(raw: Record<string, unknown>): CreateArticleInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ApiError(400, "bad_request", "Request body must be a JSON object");
  }
  const input: CreateArticleInput = {
    locale: typeof raw.locale === "string" ? raw.locale : "",
    title: typeof raw.title === "string" ? raw.title : "",
    bodyMarkdown: typeof raw.body_markdown === "string" ? raw.body_markdown : "",
  };
  if (raw.body_markdown === undefined) {
    throw new ApiError(422, "validation_failed", "body_markdown is required", { fields: { body_markdown: "required" } });
  }
  if (raw.translation_key !== undefined) input.translationKey = asString(raw.translation_key, "translation_key");
  if (raw.slug !== undefined) input.slug = asString(raw.slug, "slug");
  if (raw.description !== undefined) input.description = asString(raw.description, "description");
  if (raw.cover_media_id !== undefined) input.coverMediaId = asNullableString(raw.cover_media_id, "cover_media_id");
  if (raw.author !== undefined) input.author = asNullableString(raw.author, "author");
  if (raw.seo_title !== undefined) input.seoTitle = asNullableString(raw.seo_title, "seo_title");
  if (raw.seo_description !== undefined) input.seoDescription = asNullableString(raw.seo_description, "seo_description");
  if (raw.focus_keyword !== undefined) input.focusKeyword = asNullableString(raw.focus_keyword, "focus_keyword");
  if (raw.og_image_media_id !== undefined) input.ogImageMediaId = asNullableString(raw.og_image_media_id, "og_image_media_id");
  if (raw.noindex !== undefined) {
    if (typeof raw.noindex !== "boolean") throw new ApiError(422, "validation_failed", "noindex must be a boolean", { fields: { noindex: "must be boolean" } });
    input.noindex = raw.noindex;
  }
  if (raw.tags !== undefined) input.tags = asStringArray(raw.tags, "tags");
  if (raw.status !== undefined) input.status = asStatus(raw.status);
  if (raw.published_at !== undefined) input.publishedAt = asNullableString(raw.published_at, "published_at");
  return input;
}

export function mapPatchArticleBody(raw: Record<string, unknown>): PatchArticleInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ApiError(400, "bad_request", "Request body must be a JSON object");
  }
  const patch: PatchArticleInput = {};
  if (raw.translation_key !== undefined) patch.translationKey = asString(raw.translation_key, "translation_key");
  if (raw.locale !== undefined) patch.locale = asString(raw.locale, "locale");
  if (raw.slug !== undefined) patch.slug = asString(raw.slug, "slug");
  if (raw.title !== undefined) patch.title = asString(raw.title, "title");
  if (raw.description !== undefined) patch.description = asString(raw.description, "description");
  if (raw.body_markdown !== undefined) patch.bodyMarkdown = asString(raw.body_markdown, "body_markdown");
  if (raw.cover_media_id !== undefined) patch.coverMediaId = asNullableString(raw.cover_media_id, "cover_media_id");
  if (raw.author !== undefined) patch.author = asNullableString(raw.author, "author");
  if (raw.seo_title !== undefined) patch.seoTitle = asNullableString(raw.seo_title, "seo_title");
  if (raw.seo_description !== undefined) patch.seoDescription = asNullableString(raw.seo_description, "seo_description");
  if (raw.focus_keyword !== undefined) patch.focusKeyword = asNullableString(raw.focus_keyword, "focus_keyword");
  if (raw.og_image_media_id !== undefined) patch.ogImageMediaId = asNullableString(raw.og_image_media_id, "og_image_media_id");
  if (raw.noindex !== undefined) {
    if (typeof raw.noindex !== "boolean") throw new ApiError(422, "validation_failed", "noindex must be a boolean", { fields: { noindex: "must be boolean" } });
    patch.noindex = raw.noindex;
  }
  if (raw.tags !== undefined) patch.tags = asStringArray(raw.tags, "tags");
  if (raw.version !== undefined) {
    if (typeof raw.version !== "number" || !Number.isInteger(raw.version)) {
      throw new ApiError(400, "bad_request", "version must be an integer");
    }
    patch.version = raw.version;
  }
  return patch;
}

export function rateLimitFromEnv(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}
