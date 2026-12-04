import { ApiError } from "../api/errors";
import type { Article, MediaRecord, SeoWarning } from "../content/types";
import { getArticleById, patchArticle } from "../content/service";
import { uploadMediaFromBytes } from "./service";
import type { SiteConfig } from "../i18n";
import type { SiteUserConfig } from "../../site.config";

export const COVER_AI_MODEL = "@cf/black-forest-labs/flux-2-klein-4b" as const;
export const COVER_IMAGE_WIDTH = 1200;
export const COVER_IMAGE_HEIGHT = 624;
export const COVER_PROMPT_MAX_LENGTH = 1000;

export const COVER_HOUSE_STYLE =
  "Clean abstract/technical editorial illustration, crisp neutral background with the site accent color, no text, letters, words, or watermarks in the image, no third-party company logos, no human faces or portraits, wide editorial blog cover composition.";

export interface CoverAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

function validatePromptField(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new ApiError(422, "validation_failed", `${field} must be a string`, { fields: { [field]: "must be a string" } });
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ApiError(422, "validation_failed", `${field} must be non-empty`, { fields: { [field]: "required" } });
  }
  if (trimmed.length > COVER_PROMPT_MAX_LENGTH) {
    throw new ApiError(422, "validation_failed", `${field} too long`, { fields: { [field]: "too_long" } });
  }
  return trimmed;
}

export function buildCoverPrompt(
  article: Pick<Article, "title" | "description" | "tags">,
  opts?: { prompt?: string; accentColor?: string | null },
): string {
  if (opts?.prompt !== undefined) {
    if (typeof opts.prompt !== "string") {
      throw new ApiError(422, "validation_failed", "prompt must be a string", { fields: { prompt: "must be a string" } });
    }
    const trimmed = opts.prompt.trim();
    if (trimmed.length === 0) {
      throw new ApiError(422, "validation_failed", "prompt must be non-empty", { fields: { prompt: "required" } });
    }
    if (trimmed.length > COVER_PROMPT_MAX_LENGTH) {
      throw new ApiError(422, "validation_failed", "prompt too long", { fields: { prompt: "too_long" } });
    }
    return trimmed;
  }

  const parts: string[] = [];
  parts.push(`Title: ${article.title}`);
  if (article.description && article.description.trim()) {
    parts.push(`Description: ${article.description.trim()}`);
  }
  if (article.tags && article.tags.length > 0) {
    parts.push(`Tags: ${article.tags.join(", ")}`);
  }
  if (opts?.accentColor) {
    parts.push(`Accent color: ${opts.accentColor}`);
  }
  parts.push(COVER_HOUSE_STYLE);

  let composed = parts.join(". ");
  if (composed.length > COVER_PROMPT_MAX_LENGTH) {
    composed = composed.slice(0, COVER_PROMPT_MAX_LENGTH);
  }
  return composed;
}

export function defaultCoverAlt(title: string): string {
  return `Cover illustration for ${title}`.slice(0, 500);
}

function decodeBase64Image(value: string): Uint8Array {
  let b64 = value.trim();
  const dataUrlMatch = b64.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.*)$/);
  if (dataUrlMatch) b64 = dataUrlMatch[1]!;
  // normalize
  b64 = b64.replace(/\s/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function extractImageBytes(result: unknown): Uint8Array | null {
  if (result instanceof Uint8Array) {
    return result.byteLength > 0 ? result : null;
  }
  if (result instanceof ArrayBuffer) {
    const bytes = new Uint8Array(result);
    return bytes.byteLength > 0 ? bytes : null;
  }
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    if (typeof r.image === "string") {
      try {
        const bytes = decodeBase64Image(r.image);
        return bytes.byteLength > 0 ? bytes : null;
      } catch {
        return null;
      }
    }
    // maybe nested
    if (r.response && typeof r.response === "object") {
      return extractImageBytes(r.response);
    }
    // array of bytes?
    if (Array.isArray(r.data)) {
      const bytes = new Uint8Array(r.data as number[]);
      return bytes.byteLength > 0 ? bytes : null;
    }
  }
  return null;
}

export async function generateArticleCover(deps: {
  db: D1Database;
  bucket: R2Bucket;
  ai?: CoverAiBinding | null;
  site: SiteConfig;
  userConfig?: SiteUserConfig;
  now?: Date;
}, input: {
  articleId: string;
  prompt?: unknown;
  alt?: unknown;
  expectedVersion?: number;
}): Promise<{ article: Article; media: MediaRecord; deduplicated: boolean; seoWarnings: SeoWarning[] }> {
  if (!deps.ai || typeof deps.ai.run !== "function") {
    throw new ApiError(503, "ai_unavailable", "Workers AI binding (AI) is not configured");
  }

  // validate prompt
  let promptInput: string | undefined;
  if (input.prompt !== undefined && input.prompt !== null) {
    promptInput = validatePromptField(input.prompt, "prompt");
  }

  // validate alt
  let altInput: string | undefined;
  if (input.alt !== undefined && input.alt !== null) {
    altInput = validatePromptField(input.alt, "alt");
    // alt max 500 not 1000; re-validate length
    if (altInput.length > 500) {
      throw new ApiError(422, "validation_failed", "alt must be at most 500 characters", { fields: { alt: "too_long" } });
    }
  }

  const article = await getArticleById(deps.db, input.articleId);
  if (!article) throw new ApiError(404, "not_found", "Article not found");

  if (input.expectedVersion !== undefined && article.version !== input.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: article.version });
  }

  const accentColor = deps.userConfig?.accentColor ?? null;
  const prompt = buildCoverPrompt(article, {
    ...(promptInput !== undefined ? { prompt: promptInput } : {}),
    accentColor,
  });
  // Note: buildCoverPrompt with opts.prompt uses prompt override; but we passed promptInput as opts.prompt. Good.
  // However buildCoverPrompt signature opts.prompt; if promptInput undefined, opts.prompt undefined -> compose.
  const alt = altInput !== undefined ? altInput : defaultCoverAlt(article.title);

  // Actually buildCoverPrompt above: we passed prompt: promptInput (string) even when undefined? We conditionally spread. Good.

  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", String(COVER_IMAGE_WIDTH));
  form.append("height", String(COVER_IMAGE_HEIGHT));
  const formResponse = new Response(form);
  const contentType = formResponse.headers.get("content-type") ?? "multipart/form-data";

  let result: unknown;
  try {
    result = await deps.ai.run(COVER_AI_MODEL, {
      multipart: { body: formResponse.body, contentType },
    });
  } catch {
    throw new ApiError(503, "ai_unavailable", "Workers AI binding (AI) is not configured");
  }

  const bytes = extractImageBytes(result);
  if (!bytes || bytes.byteLength === 0) {
    throw new ApiError(503, "ai_unavailable", "Workers AI returned no valid image");
  }

  const upload = await uploadMediaFromBytes(deps.db, deps.bucket, {
    bytes,
    alt,
    sourceUrl: null,
    ...(deps.now ? { now: deps.now } : {}),
  });
  const media = upload.media;
  const deduplicated = upload.deduplicated;

  const patchOpts: { locales: string[]; expectedVersion?: number; siteUrl?: string; now?: Date } = {
    locales: deps.site.locales,
    expectedVersion: input.expectedVersion ?? article.version,
    siteUrl: deps.site.url,
  };
  if (deps.now) patchOpts.now = deps.now;

  const { article: updated, seoWarnings } = await patchArticle(deps.db, article.id, {
    coverMediaId: media.id,
    ...(article.ogImageMediaId ? {} : { ogImageMediaId: media.id }),
  }, patchOpts);


  return { article: updated, media, deduplicated, seoWarnings };
}
