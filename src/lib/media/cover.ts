import { ApiError } from "../api/errors";
import type { Article, MediaRecord, SeoWarning } from "../content/types";
import { getArticleById, patchArticle } from "../content/service";
import { uploadMediaFromBytes } from "./service";
import type { SiteConfig } from "../i18n";
import type { SiteUserConfig, ThemePreset } from "../../site.config";

export const COVER_AI_MODEL = "@cf/black-forest-labs/flux-2-klein-4b" as const;
export const COVER_IMAGE_WIDTH = 1200;
export const COVER_IMAGE_HEIGHT = 624;
export const COVER_PROMPT_MAX_LENGTH = 1000;

/**
 * Fixed style for AI backgrounds. Covers are composed locally: an abstract, text-free background from
 * Workers AI plus an HTML frame with the exact title and the site logo (see scripts/cover-frame.ts).
 * The prompt never includes the article title, description, or tags, and avoids words such as
 * "text" or "logo": small FLUX models do not follow negations and those words make them paint glyphs.
 * The palette follows the theme presets in src/styles/themes/.
 */
const COVER_THEME_PALETTES: Record<ThemePreset, string> = {
  editorial: "deep teal and soft sage accents on a light warm off-white base",
  minimal: "soft neutral grays and a single charcoal accent on a clean white base",
  tech: "muted indigo and slate blue accents on a light cool gray base",
};

export function coverHouseStyle(theme: ThemePreset = "editorial"): string {
  const palette = COVER_THEME_PALETTES[theme] ?? COVER_THEME_PALETTES.editorial;
  return `soft abstract gradient background, smooth flowing shapes, ${palette}, minimal and calm, wide open empty area on the left side, subtle film grain, high quality`;
}

export const COVER_HOUSE_STYLE = coverHouseStyle("editorial");

export type CoverMode = "attach" | "background";

const COVER_MOODS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(rust|performance|speed|fast|latency|benchmark)/i, "dynamic diagonal streaks of light"],
  [/\b(ai|agent|agents|llm|model|mcp|claude|codex)/i, "gentle interconnected curves and soft nodes of light"],
  [/\b(security|auth|privacy|sandbox)/i, "layered translucent solid planes"],
  [/\b(git|worktree|workflow|devops|ci|release)/i, "parallel flowing ribbons"],
  [/\b(design|ui|ux|frontend)/i, "rounded overlapping soft shapes"],
];
const DEFAULT_COVER_MOOD = "gentle layered waves";

/** Picks a fixed mood phrase from the tags; raw tag text never reaches the prompt. */
export function coverMood(tags: readonly string[] | undefined): string {
  for (const tag of tags ?? []) {
    for (const [pattern, mood] of COVER_MOODS) if (pattern.test(tag)) return mood;
  }
  return DEFAULT_COVER_MOOD;
}

export function parseCoverMode(value: unknown): CoverMode {
  if (value === undefined || value === null || value === "attach") return "attach";
  if (value === "background") return "background";
  throw new ApiError(422, "validation_failed", "mode must be attach or background", { fields: { mode: "invalid" } });
}

/** The OG image follows a new cover when it is empty or was only a copy of the cover being replaced. */
export function ogFollowsCover(article: { ogImageMediaId?: string | null; coverMediaId?: string | null }): boolean {
  return !article.ogImageMediaId || article.ogImageMediaId === article.coverMediaId;
}

export interface CoverAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

function validateTextField(value: unknown, field: string, maxLen: number): string {
  if (typeof value !== "string") {
    throw new ApiError(422, "validation_failed", `${field} must be a string`, { fields: { [field]: "must be a string" } });
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ApiError(422, "validation_failed", `${field} must be non-empty`, { fields: { [field]: "required" } });
  }
  if (trimmed.length > maxLen) {
    throw new ApiError(422, "validation_failed", `${field} too long`, { fields: { [field]: "too_long" } });
  }
  return trimmed;
}

export function buildCoverPrompt(
  article: Pick<Article, "tags">,
  opts?: { prompt?: string; theme?: ThemePreset },
): string {
  const style = opts?.theme ? coverHouseStyle(opts.theme) : COVER_HOUSE_STYLE;
  // Reserve space for the house style so it is never clipped.
  const suffix = `, ${style}`;
  const budget = COVER_PROMPT_MAX_LENGTH - suffix.length;

  if (opts?.prompt !== undefined) {
    const trimmed = validateTextField(opts.prompt, "prompt", COVER_PROMPT_MAX_LENGTH);
    const subject = trimmed.length > budget ? trimmed.slice(0, budget) : trimmed;
    return subject + suffix;
  }

  return coverMood(article.tags) + suffix;
}

export function defaultCoverAlt(title: string): string {
  return `Cover illustration for ${title}`.slice(0, 500);
}

export function defaultBackgroundAlt(title: string): string {
  return `Abstract background for ${title}`.slice(0, 500);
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
  /** "attach" (default) sets the image as the cover; "background" only stores it for local composition. */
  mode?: unknown;
}): Promise<{ article: Article; media: MediaRecord; deduplicated: boolean; seoWarnings: SeoWarning[]; attached: boolean }> {
  const mode = parseCoverMode(input.mode);
  // validate prompt
  let promptInput: string | undefined;
  if (input.prompt !== undefined && input.prompt !== null) {
    promptInput = validateTextField(input.prompt, "prompt", COVER_PROMPT_MAX_LENGTH);
  }

  // validate alt
  let altInput: string | undefined;
  if (input.alt !== undefined && input.alt !== null) {
    altInput = validateTextField(input.alt, "alt", 500);
  }

  const article = await getArticleById(deps.db, input.articleId);
  if (!article) throw new ApiError(404, "not_found", "Article not found");

  if (input.expectedVersion !== undefined && article.version !== input.expectedVersion) {
    throw new ApiError(409, "version_conflict", "version conflict", { current_version: article.version });
  }

  if (!deps.ai || typeof deps.ai.run !== "function") {
    throw new ApiError(503, "ai_unavailable", "Workers AI binding (AI) is not configured");
  }

  const prompt = buildCoverPrompt(article, {
    ...(promptInput !== undefined ? { prompt: promptInput } : {}),
    ...(deps.userConfig?.theme ? { theme: deps.userConfig.theme } : {}),
  });
  const alt = altInput !== undefined
    ? altInput
    : mode === "background"
      ? defaultBackgroundAlt(article.title)
      : defaultCoverAlt(article.title);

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
    throw new ApiError(503, "ai_unavailable", "Workers AI cover generation failed");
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

  if (mode === "background") {
    // Not referenced by any article, so the daily media GC removes it after the TTL unless it is used.
    return { article, media, deduplicated, seoWarnings: [], attached: false };
  }

  const patchOpts: { locales: string[]; expectedVersion?: number; siteUrl?: string; now?: Date } = {
    locales: deps.site.locales,
    expectedVersion: input.expectedVersion ?? article.version,
    siteUrl: deps.site.url,
  };
  if (deps.now) patchOpts.now = deps.now;

  const { article: updated, seoWarnings } = await patchArticle(deps.db, article.id, {
    coverMediaId: media.id,
    ...(ogFollowsCover(article) ? { ogImageMediaId: media.id } : {}),
  }, patchOpts);

  return { article: updated, media, deduplicated, seoWarnings, attached: true };
}
