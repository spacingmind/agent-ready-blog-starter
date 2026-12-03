import { ApiError } from "../api/errors";
import type { MediaRecord } from "../content/types";
import { MAX_MEDIA_BYTES, sniffAndValidateImage } from "./sniff";
import { fetchSafeMediaBytes } from "./ssrf";

interface MediaRow {
  id: string;
  sha256: string;
  r2_key: string;
  mime: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  source_url: string | null;
  created_at: string;
  unreferenced_since: string | null;
}

function toMediaRecord(row: MediaRow): MediaRecord {
  return {
    id: row.id,
    sha256: row.sha256,
    r2Key: row.r2_key,
    url: "/" + row.r2_key,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    alt: row.alt,
    sourceUrl: row.source_url,
    createdAt: row.created_at,
    unreferencedSince: row.unreferenced_since,
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Uint8Array's BufferSource typing can be parameterized to ArrayBufferLike in TS 5.x+;
  // copy into a concrete ArrayBuffer for strict DOM typing.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function validateAlt(alt: unknown): string {
  if (typeof alt !== "string" || alt.trim().length === 0) {
    throw new ApiError(422, "validation_failed", "alt is required", { fields: { alt: "required" } });
  }
  const trimmed = alt.trim();
  if (trimmed.length > 500) {
    throw new ApiError(422, "validation_failed", "alt must be at most 500 characters", {
      fields: { alt: "too_long" },
    });
  }
  return trimmed;
}

async function getMediaBySha256(db: D1Database, sha256: string): Promise<MediaRecord | null> {
  const row = await db.prepare("SELECT * FROM media WHERE sha256 = ?1").bind(sha256).first<MediaRow>();
  return row ? toMediaRecord(row) : null;
}

export async function uploadMediaFromBytes(
  db: D1Database,
  bucket: R2Bucket,
  input: { bytes: Uint8Array; alt: string; sourceUrl?: string | null; now?: Date },
): Promise<{ media: MediaRecord; deduplicated: boolean }> {
  const alt = validateAlt(input.alt);
  const sniffed = sniffAndValidateImage(input.bytes);
  const sha256 = await sha256Hex(input.bytes);
  const r2Key = `media/${sha256}.${sniffed.ext}`;
  const now = (input.now ?? new Date()).toISOString();
  const sourceUrl = input.sourceUrl ?? null;

  const existing = await getMediaBySha256(db, sha256);
  if (existing) {
    const head = await bucket.head(existing.r2Key);
    if (!head) {
      await bucket.put(existing.r2Key, input.bytes, {
        httpMetadata: { contentType: existing.mime, cacheControl: "public, max-age=31536000, immutable" },
      });
    }
    return { media: existing, deduplicated: true };
  }

  await bucket.put(r2Key, input.bytes, {
    httpMetadata: { contentType: sniffed.mime, cacheControl: "public, max-age=31536000, immutable" },
  });

  const id = crypto.randomUUID();
  const record: MediaRecord = {
    id,
    sha256,
    r2Key,
    url: "/" + r2Key,
    mime: sniffed.mime,
    sizeBytes: input.bytes.byteLength,
    width: sniffed.width,
    height: sniffed.height,
    alt,
    sourceUrl,
    createdAt: now,
    unreferencedSince: now,
  };

  await db
    .prepare(
      `INSERT INTO media (id, sha256, r2_key, mime, size_bytes, width, height, alt, source_url, created_at, unreferenced_since)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
    .bind(
      record.id,
      record.sha256,
      record.r2Key,
      record.mime,
      record.sizeBytes,
      record.width,
      record.height,
      record.alt,
      record.sourceUrl,
      record.createdAt,
      record.unreferencedSince,
    )
    .run();

  return { media: record, deduplicated: false };
}

export async function uploadMediaFromUrl(
  db: D1Database,
  bucket: R2Bucket,
  input: { sourceUrl: string; alt: string; fetchFn?: typeof fetch; now?: Date },
): Promise<{ media: MediaRecord; deduplicated: boolean }> {
  validateAlt(input.alt);
  const fetchOpts: { fetchFn?: typeof fetch; maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {
    maxBytes: MAX_MEDIA_BYTES,
  };
  if (input.fetchFn !== undefined) fetchOpts.fetchFn = input.fetchFn;
  const { bytes, finalUrl } = await fetchSafeMediaBytes(input.sourceUrl, fetchOpts);
  const uploadInput: { bytes: Uint8Array; alt: string; sourceUrl?: string | null; now?: Date } = {
    bytes,
    alt: input.alt,
    sourceUrl: finalUrl,
  };
  if (input.now !== undefined) uploadInput.now = input.now;
  return uploadMediaFromBytes(db, bucket, uploadInput);
}

export async function listMedia(db: D1Database, opts?: { limit?: number; offset?: number }): Promise<MediaRecord[]> {
  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 200);
  const offset = Math.max(opts?.offset ?? 0, 0);
  const { results } = await db
    .prepare("SELECT * FROM media ORDER BY created_at DESC, id DESC LIMIT ?1 OFFSET ?2")
    .bind(limit, offset)
    .all<MediaRow>();
  return results.map(toMediaRecord);
}

export async function getMediaById(db: D1Database, id: string): Promise<MediaRecord | null> {
  const row = await db.prepare("SELECT * FROM media WHERE id = ?1").bind(id).first<MediaRow>();
  return row ? toMediaRecord(row) : null;
}

export async function deleteMedia(
  db: D1Database,
  bucket: R2Bucket,
  id: string,
): Promise<{ deleted: true }> {
  const row = await db.prepare("SELECT * FROM media WHERE id = ?1").bind(id).first<MediaRow>();
  if (!row) {
    throw new ApiError(404, "not_found", "Media not found");
  }

  const refs = await db
    .prepare(
      `SELECT DISTINCT am.article_id
       FROM article_media am
       JOIN articles a ON a.id = am.article_id
       WHERE am.media_id = ?1 AND a.deleted_at IS NULL
       ORDER BY am.article_id`,
    )
    .bind(id)
    .all<{ article_id: string }>();
  const articleIds = refs.results.map((r) => r.article_id);
  if (articleIds.length > 0) {
    throw new ApiError(409, "media_referenced", "Media is referenced by one or more articles", {
      article_ids: articleIds,
    });
  }

  await db.prepare("DELETE FROM media WHERE id = ?1").bind(id).run();
  await bucket.delete(row.r2_key);
  return { deleted: true };
}
