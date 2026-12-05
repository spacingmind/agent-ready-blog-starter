import { ApiError } from "../api/errors";
import { serializeArticle, serializeMedia } from "../api/http";
import type { AuthenticatedKey } from "../content/types";
import type { SiteConfig } from "../i18n";
import { createArticle, deleteArticle, getArticleById, listArticles, patchArticle, publishArticle, unpublishArticle } from "../content/service";
import type { CreateArticleInput, PatchArticleInput } from "../content/types";
import { uploadMediaFromBytes, uploadMediaFromUrl } from "../media/service";
import { generateArticleCover } from "../media/cover";
import type { CoverAiBinding } from "../media/cover";
import { resolveSiteConfig } from "../../site.config";
import type { SiteUserConfig } from "../../site.config";
import type { McpToolDef } from "./protocol";

interface Deps {
  db: D1Database;
  bucket: R2Bucket;
  site: SiteConfig;
  key: AuthenticatedKey;
  fetchFn?: typeof fetch;
  ai?: CoverAiBinding | null;
  userConfig?: SiteUserConfig;
}

function hasScope(key: AuthenticatedKey, scope: string): boolean {
  return key.scopes.includes(scope as never);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" ? v : undefined;
}

async function applyImages(
  db: D1Database,
  bucket: R2Bucket,
  body: string,
  images: Array<{ placeholder: string; source_url?: string; sourceUrl?: string; alt: string }>,
  fetchFn?: typeof fetch,
): Promise<string> {
  let out = body;
  for (const img of images) {
    const sourceUrl = img.source_url ?? img.sourceUrl;
    if (!sourceUrl) throw new ApiError(422, "validation_failed", "source_url required");
    const alt = img.alt;
    const uploaded = await uploadMediaFromUrl(db, bucket, {
      sourceUrl,
      alt,
      ...(fetchFn !== undefined ? { fetchFn } : {}),
    });
    const md = `![${alt}](${uploaded.media.url})`;
    out = out.split(img.placeholder).join(md);
  }
  return out;
}

export function buildAdminMcpTools(deps: Deps): McpToolDef[] {
  const { db, bucket, site, key, fetchFn, ai, userConfig } = deps;
  const tools: McpToolDef[] = [];

  // list_articles (always)
  tools.push({
    name: "list_articles",
    description: "List articles (drafts only if read_drafts scope).",
    inputSchema: {
      type: "object",
      properties: {
        locale: { type: "string" },
        status: { type: "string" },
        tag: { type: "string" },
        q: { type: "string" },
        cursor: { type: "string" },
        limit: { type: "integer" },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      const includeDrafts = hasScope(key, "read_drafts");
      const statusRaw = str(args.status);
      if (statusRaw === "draft" && !includeDrafts) {
        throw new ApiError(403, "insufficient_scope", "Missing scope: read_drafts");
      }
      const result = await listArticles(db, {
        includeDrafts,
        ...(str(args.locale) ? { locale: str(args.locale)! } : {}),
        ...(statusRaw === "draft" || statusRaw === "published" ? { status: statusRaw as "draft" | "published" } : {}),
        ...(str(args.tag) ? { tag: str(args.tag)! } : {}),
        ...(str(args.q) ? { q: str(args.q)! } : {}),
        ...(str(args.cursor) ? { cursor: str(args.cursor)! } : {}),
        ...(num(args.limit) !== undefined ? { limit: num(args.limit)! } : {}),
      });
      return result.items.map((a) => serializeArticle(a, site.url));
    },
  });

  // get_article (always)
  tools.push({
    name: "get_article",
    description: "Get an article by id (enforces read_drafts for non-public).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    handler: async (args) => {
      const id = String(args.id ?? "");
      const article = await getArticleById(db, id);
      if (!article) throw new ApiError(404, "not_found", "not found");
      const visible = article.deletedAt === null && article.status === "published" && article.publishedAt !== null && article.publishedAt <= new Date().toISOString();
      if (!visible && !hasScope(key, "read_drafts")) {
        throw new ApiError(403, "insufficient_scope", "Missing scope: read_drafts");
      }
      return serializeArticle(article, site.url);
    },
  });

  // create_article (write)
  if (hasScope(key, "write")) {
    tools.push({
      name: "create_article",
      description: "Create an article.",
      inputSchema: {
        type: "object",
        properties: {
          locale: { type: "string" },
          title: { type: "string" },
          body_markdown: { type: "string" },
          bodyMarkdown: { type: "string" },
          slug: { type: "string" },
          description: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          status: { type: "string" },
          published_at: { type: "string" },
          publishedAt: { type: "string" },
          images: { type: "array" },
        },
        required: ["locale", "title"],
        additionalProperties: true,
      },
      handler: async (args) => {
        let bodyMarkdown = str(args.body_markdown) ?? str(args.bodyMarkdown) ?? "";
        const images = Array.isArray(args.images) ? (args.images as Array<{ placeholder: string; source_url?: string; sourceUrl?: string; alt: string }>) : [];
        if (images.length > 0) {
          bodyMarkdown = await applyImages(db, bucket, bodyMarkdown, images, fetchFn);
        }
        const input: CreateArticleInput = {
          locale: String(args.locale ?? ""),
          title: String(args.title ?? ""),
          bodyMarkdown,
        };
        if (str(args.slug) !== undefined) input.slug = str(args.slug)!;
        if (str(args.description) !== undefined) input.description = str(args.description)!;
        if (Array.isArray(args.tags)) input.tags = args.tags as string[];
        const statusRaw = str(args.status);
        if (statusRaw === "draft" || statusRaw === "published") input.status = statusRaw;
        const pub = str(args.published_at) ?? str(args.publishedAt);
        if (pub !== undefined) input.publishedAt = pub;
        if (input.status === "published") {
          // require publish scope for published
          if (!hasScope(key, "publish")) throw new ApiError(403, "insufficient_scope", "Missing scope: publish");
          if (!input.publishedAt) input.publishedAt = new Date().toISOString();
        }
        const { article, seoWarnings } = await createArticle(db, input, {
          locales: site.locales,
          siteUrl: site.url,
        });
        return { ...serializeArticle(article, site.url), seo_warnings: seoWarnings };
      },
    });
  }

  // update_article (write)
  if (hasScope(key, "write")) {
    tools.push({
      name: "update_article",
      description: "Update an article.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          locale: { type: "string" },
          title: { type: "string" },
          body_markdown: { type: "string" },
          bodyMarkdown: { type: "string" },
          slug: { type: "string" },
          description: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          version: { type: "integer" },
          images: { type: "array" },
        },
        required: ["id"],
        additionalProperties: true,
      },
      handler: async (args) => {
        const id = String(args.id ?? "");
        const existing = await getArticleById(db, id);
        if (!existing) throw new ApiError(404, "not_found", "not found");
        const images = Array.isArray(args.images) ? (args.images as Array<{ placeholder: string; source_url?: string; sourceUrl?: string; alt: string }>) : [];
        let bodyMarkdown = str(args.body_markdown) ?? str(args.bodyMarkdown);
        if (images.length > 0) {
          const base = bodyMarkdown ?? existing.bodyMarkdown;
          bodyMarkdown = await applyImages(db, bucket, base, images, fetchFn);
        }
        const patch: PatchArticleInput = {};
        if (str(args.locale) !== undefined) patch.locale = str(args.locale)!;
        if (str(args.title) !== undefined) patch.title = str(args.title)!;
        if (bodyMarkdown !== undefined) patch.bodyMarkdown = bodyMarkdown;
        if (str(args.slug) !== undefined) patch.slug = str(args.slug)!;
        if (str(args.description) !== undefined) patch.description = str(args.description)!;
        if (Array.isArray(args.tags)) patch.tags = args.tags as string[];
        if (num(args.version) !== undefined) patch.version = num(args.version)!;
        const { article, seoWarnings } = await patchArticle(db, id, patch, {
          locales: site.locales,
          siteUrl: site.url,
        });
        return { ...serializeArticle(article, site.url), seo_warnings: seoWarnings };
      },
    });
  }

  // publish_article (publish)
  if (hasScope(key, "publish")) {
    tools.push({
      name: "publish_article",
      description: "Publish an article.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, published_at: { type: "string" }, publishedAt: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const id = String(args.id ?? "");
        const publishedAt = str(args.published_at) ?? str(args.publishedAt);
        const { article, seoWarnings } = await publishArticle(db, id, {
          ...(publishedAt ? { publishedAt } : {}),
          siteUrl: site.url,
        });
        return { ...serializeArticle(article, site.url), seo_warnings: seoWarnings };
      },
    });
  }

  // unpublish_article (publish)
  if (hasScope(key, "publish")) {
    tools.push({
      name: "unpublish_article",
      description: "Unpublish an article (revert to draft).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const id = String(args.id ?? "");
        const article = await unpublishArticle(db, id);
        return serializeArticle(article, site.url);
      },
    });
  }

  // delete_article (delete)
  if (hasScope(key, "delete")) {
    tools.push({
      name: "delete_article",
      description: "Delete an article (soft by default; hard if hard=true).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" }, hard: { type: "boolean" } },
        required: ["id"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const id = String(args.id ?? "");
        const hard = bool(args.hard) === true;
        return deleteArticle(db, id, { hard });
      },
    });
  }

  // upload_media (write)
  if (hasScope(key, "write")) {
    tools.push({
      name: "upload_media",
      description: "Upload media (alt required; source_url OR base64 <= 2 MiB).",
      inputSchema: {
        type: "object",
        properties: {
          alt: { type: "string" },
          source_url: { type: "string" },
          sourceUrl: { type: "string" },
          base64: { type: "string" },
        },
        required: ["alt"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const alt = String(args.alt ?? "");
        const sourceUrl = str(args.source_url) ?? str(args.sourceUrl);
        const base64 = str(args.base64);
        if (sourceUrl) {
          const uploaded = await uploadMediaFromUrl(db, bucket, {
            sourceUrl,
            alt,
            ...(fetchFn !== undefined ? { fetchFn } : {}),
          });
          return uploaded.media;
        }
        if (base64) {
          const maxBytes = 2 * 1024 * 1024;
          // Fast-fail before decoding if base64 string clearly exceeds 2 MiB decoded
          if (base64.length > Math.ceil((maxBytes * 4) / 3) + 4) {
            throw new ApiError(413, "too_large", "base64 payload exceeds 2 MiB");
          }
          let binary: string;
          try {
            binary = atob(base64);
          } catch {
            throw new ApiError(422, "validation_failed", "Invalid base64 payload");
          }
          if (binary.length > maxBytes) {
            throw new ApiError(413, "too_large", "base64 payload exceeds 2 MiB");
          }
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const uploaded = await uploadMediaFromBytes(db, bucket, { bytes, alt });
          return uploaded.media;
        }
        throw new ApiError(422, "validation_failed", "source_url or base64 required");
      },
    });
  }

  // generate_cover (write)
  if (hasScope(key, "write")) {
    tools.push({
      name: "generate_cover",
      description:
        "Generate an abstract, text-free AI image for an article. mode \"background\" (recommended) only stores it and returns the media, so you can compose the final cover locally with `bun run blog cover <id>` (exact title and logo over the background). mode \"attach\" (default) sets the raw AI image as the cover and OG image.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          prompt: { type: "string" },
          alt: { type: "string" },
          mode: { type: "string", enum: ["attach", "background"] },
          version: { type: "integer" },
        },
        required: ["id"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const id = String(args.id ?? "");
        const uc = userConfig ?? resolveSiteConfig();
        const ev = num(args.version);
        const { article, media, deduplicated, seoWarnings, attached } = await generateArticleCover(
          { db, bucket, site, ai: ai ?? null, userConfig: uc },
          { articleId: id, prompt: args.prompt, alt: args.alt, mode: args.mode, ...(ev !== undefined ? { expectedVersion: ev } : {}) },
        );
        if (!attached) return { media: serializeMedia(media), deduplicated, attached: false };
        return { article: serializeArticle(article, site.url), media: serializeMedia(media), deduplicated, seo_warnings: seoWarnings, attached: true };
      },
    });
  }

  return tools;
}