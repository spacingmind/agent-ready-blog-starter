import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { rateLimitFromEnv } from "../../../../lib/api/article-input";
import { ApiError, apiErrorResponse } from "../../../../lib/api/errors";
import { checkWriteRateLimit, jsonResponse, parseJsonBody } from "../../../../lib/api/http";
import { authenticateRequest, requireScope } from "../../../../lib/auth/keys";
import type { MediaRecord } from "../../../../lib/content/types";
import { listMedia, uploadMediaFromBytes, uploadMediaFromUrl } from "../../../../lib/media/service";
import { MAX_MEDIA_BYTES } from "../../../../lib/media/sniff";

function serializeMedia(m: MediaRecord) {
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

export const GET: APIRoute = async ({ request, url }) => {
  try {
    await authenticateRequest(env.DB, env, request);
    const limitParam = url.searchParams.get("limit");
    const offsetParam = url.searchParams.get("offset");
    const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
    const offset = offsetParam ? Number.parseInt(offsetParam, 10) : undefined;
    const items = await listMedia(env.DB, {
      ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
      ...(offset !== undefined && Number.isFinite(offset) ? { offset } : {}),
    });
    return jsonResponse({ items: items.map(serializeMedia) });
  } catch (err) {
    return apiErrorResponse(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const key = await authenticateRequest(env.DB, env, request);
    requireScope(key, "write");
    checkWriteRateLimit(key.id, rateLimitFromEnv(env.API_RATE_LIMIT_PER_MIN));

    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

    if (contentType.includes("multipart/form-data")) {
      const contentLength = request.headers.get("content-length");
      if (contentLength && Number.parseInt(contentLength, 10) > MAX_MEDIA_BYTES + 256 * 1024) {
        throw new ApiError(413, "too_large", "Upload exceeds maximum allowed size");
      }
      const form = await request.formData();
      const file = form.get("file");
      const alt = form.get("alt");
      if (!(file instanceof File)) {
        throw new ApiError(422, "validation_failed", "file is required", { fields: { file: "required" } });
      }
      if (file.size > MAX_MEDIA_BYTES) {
        throw new ApiError(413, "too_large", `Image exceeds ${MAX_MEDIA_BYTES} bytes`);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { media, deduplicated } = await uploadMediaFromBytes(env.DB, env.MEDIA, {
        bytes,
        alt: typeof alt === "string" ? alt : "",
      });
      return jsonResponse(
        { ...serializeMedia(media), deduplicated },
        { status: deduplicated ? 200 : 201 },
      );
    }

    if (contentType.includes("application/json")) {
      const body = await parseJsonBody<{ source_url?: unknown; alt?: unknown }>(request, 32_768);
      if (typeof body.source_url !== "string" || !body.source_url.trim()) {
        throw new ApiError(422, "validation_failed", "source_url is required", { fields: { source_url: "required" } });
      }
      const { media, deduplicated } = await uploadMediaFromUrl(env.DB, env.MEDIA, {
        sourceUrl: body.source_url.trim(),
        alt: typeof body.alt === "string" ? body.alt : "",
      });
      return jsonResponse(
        { ...serializeMedia(media), deduplicated },
        { status: deduplicated ? 200 : 201 },
      );
    }

    throw new ApiError(415, "unsupported_media", "Content-Type must be multipart/form-data or application/json");
  } catch (err) {
    return apiErrorResponse(err);
  }
};
