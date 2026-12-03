import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api/errors";
import { runMediaGc } from "../src/lib/media/gc";
import { deleteMedia, sha256Hex, uploadMediaFromBytes, uploadMediaFromUrl } from "../src/lib/media/service";
import { sniffAndValidateImage, MAX_MEDIA_BYTES } from "../src/lib/media/sniff";
import { assertSafeSourceUrl, fetchSafeMediaBytes } from "../src/lib/media/ssrf";

function bytes(...nums: number[]): Uint8Array {
  return new Uint8Array(nums);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

function u32be(n: number): Uint8Array {
  return bytes((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}
function u32le(n: number): Uint8Array {
  return bytes(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
}
function u24le(n: number): Uint8Array {
  return bytes(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff);
}
function ascii(s: string): Uint8Array {
  return new Uint8Array(Array.from(s, (c) => c.charCodeAt(0)));
}

// Minimal CRC32 for PNG chunks (not strictly needed by our sniffer, but makes bytes well-formed)
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(data: Uint8Array): Uint8Array {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) c = crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return u32be((c ^ 0xffffffff) >>> 0);
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const t = ascii(type);
  return concat(u32be(data.length), t, data, crc32(concat(t, data)));
}

function makePng(width: number, height: number): Uint8Array {
  const sig = bytes(137, 80, 78, 71, 13, 10, 26, 10);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return concat(sig, pngChunk("IHDR", ihdr), pngChunk("IEND", new Uint8Array()));
}

function makeGif(width: number, height: number): Uint8Array {
  // GIF89a header + logical screen descriptor + trailer
  const out = new Uint8Array(13);
  out.set(ascii("GIF89a"), 0);
  out[6] = width & 0xff;
  out[7] = (width >> 8) & 0xff;
  out[8] = height & 0xff;
  out[9] = (height >> 8) & 0xff;
  out[10] = 0; // packed
  out[11] = 0; // bg
  out[12] = 0; // aspect
  return concat(out, bytes(0x3b)); // trailer
}

function makeJpeg(width: number, height: number): Uint8Array {
  // SOF0 segment: length 17 (0x11), precision 8, height, width, components 1
  const sof = new Uint8Array(19); // FF C0 + length(2) + data(15)
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof[2] = 0x00;
  sof[3] = 0x11;
  sof[4] = 0x08; // precision
  sof[5] = (height >> 8) & 0xff;
  sof[6] = height & 0xff;
  sof[7] = (width >> 8) & 0xff;
  sof[8] = width & 0xff;
  sof[9] = 0x01; // components
  sof[10] = 0x01; // id
  sof[11] = 0x22; // sampling
  sof[12] = 0x00; // qt
  // remaining bytes zero
  return concat(bytes(0xff, 0xd8, 0xff), sof, bytes(0xff, 0xd9));
}

function makeWebpVp8x(width: number, height: number): Uint8Array {
  const chunkType = ascii("VP8X");
  const payload = new Uint8Array(10);
  // flags 0, reserved 0
  payload.set(u24le(width - 1), 4);
  payload.set(u24le(height - 1), 7);
  const chunk = concat(chunkType, u32le(payload.length), payload);
  const riffSize = 4 + chunk.length; // "WEBP" + chunk
  return concat(ascii("RIFF"), u32le(riffSize), ascii("WEBP"), chunk);
}

function makeWebpVp8Lossy(width: number, height: number): Uint8Array {
  // VP8 keyframe: frame tag(3) + start code 9d 01 2a + width(2) + height(2)
  const payload = new Uint8Array(10);
  payload[0] = 0x00; // frame tag (keyframe)
  payload[1] = 0x00;
  payload[2] = 0x00;
  payload[3] = 0x9d;
  payload[4] = 0x01;
  payload[5] = 0x2a;
  payload[6] = width & 0xff;
  payload[7] = (width >> 8) & 0x3f;
  payload[8] = height & 0xff;
  payload[9] = (height >> 8) & 0x3f;
  const chunk = concat(ascii("VP8 "), u32le(payload.length), payload);
  const riffSize = 4 + chunk.length;
  return concat(ascii("RIFF"), u32le(riffSize), ascii("WEBP"), chunk);
}

function makeWebpVp8l(width: number, height: number): Uint8Array {
  // VP8L: signature 0x2F, then 28-bit width-1 and height-1
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  const payload = concat(bytes(0x2f), u32le(bits >>> 0));
  const chunk = concat(ascii("VP8L"), u32le(payload.length), payload);
  const riffSize = 4 + chunk.length;
  return concat(ascii("RIFF"), u32le(riffSize), ascii("WEBP"), chunk);
}

async function resetDb() {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec("DELETE FROM article_media; DELETE FROM media; DELETE FROM slug_history; DELETE FROM article_tags; DELETE FROM articles;");
}

beforeEach(async () => {
  await resetDb();
});

describe("sniffAndValidateImage", () => {
  it("accepts valid PNG and extracts dimensions", () => {
    const img = sniffAndValidateImage(makePng(320, 240));
    expect(img).toEqual({ mime: "image/png", ext: "png", width: 320, height: 240 });
  });

  it("accepts valid JPEG and extracts dimensions", () => {
    const img = sniffAndValidateImage(makeJpeg(640, 480));
    expect(img).toEqual({ mime: "image/jpeg", ext: "jpg", width: 640, height: 480 });
  });

  it("accepts valid GIF and extracts dimensions", () => {
    const img = sniffAndValidateImage(makeGif(100, 200));
    expect(img).toEqual({ mime: "image/gif", ext: "gif", width: 100, height: 200 });
  });

  it("accepts valid WebP (VP8X) and extracts dimensions", () => {
    const img = sniffAndValidateImage(makeWebpVp8x(300, 150));
    expect(img).toEqual({ mime: "image/webp", ext: "webp", width: 300, height: 150 });
  });

  it("accepts valid WebP (VP8 lossy) and extracts dimensions", () => {
    const img = sniffAndValidateImage(makeWebpVp8Lossy(300, 150));
    expect(img).toEqual({ mime: "image/webp", ext: "webp", width: 300, height: 150 });
  });

  it("accepts valid WebP (VP8L lossless) and extracts dimensions", () => {
    const img = sniffAndValidateImage(makeWebpVp8l(300, 150));
    expect(img).toEqual({ mime: "image/webp", ext: "webp", width: 300, height: 150 });
  });

  it("rejects SVG", () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(() => sniffAndValidateImage(svg)).toThrow(ApiError);
    try {
      sniffAndValidateImage(svg);
    } catch (e) {
      const err = e as ApiError;
      expect(err.status).toBe(415);
      expect(err.code).toBe("unsupported_media");
    }
  });

  it("rejects plain text (415)", () => {
    const txt = new TextEncoder().encode("hello world");
    try {
      sniffAndValidateImage(txt);
      throw new Error("should have thrown");
    } catch (e) {
      const err = e as ApiError;
      expect(err.status).toBe(415);
      expect(err.code).toBe("unsupported_media");
    }
  });

  it("rejects corrupt bytes (415)", () => {
    try {
      sniffAndValidateImage(bytes(0x00, 0x01, 0x02, 0x03, 0x04, 0x05));
      throw new Error("should have thrown");
    } catch (e) {
      const err = e as ApiError;
      expect(err.status).toBe(415);
      expect(err.code).toBe("unsupported_media");
    }
  });

  it("rejects > 10 MiB (413)", () => {
    const big = new Uint8Array(MAX_MEDIA_BYTES + 1);
    big[0] = 0x89; // looks like PNG start, but size check comes first
    try {
      sniffAndValidateImage(big);
      throw new Error("should have thrown");
    } catch (e) {
      const err = e as ApiError;
      expect(err.status).toBe(413);
      expect(err.code).toBe("too_large");
    }
  });
});

describe("SSRF protection", () => {
  it("blocks private/loopback/internal URLs", () => {
    const blocked = [
      "http://127.0.0.1/image.png",
      "http://localhost/image.png",
      "http://169.254.169.254/latest/meta-data",
      "http://10.0.0.1/image.png",
      "http://[::1]/image.png",
      "http://[::ffff:127.0.0.1]/image.png",
      "http://[64:ff9b::127.0.0.1]/",
      "http://[64:ff9b::169.254.169.254]/latest/meta-data",
    ];
    for (const url of blocked) {
      expect(() => assertSafeSourceUrl(url)).toThrow(ApiError);
      try {
        assertSafeSourceUrl(url);
      } catch (e) {
        expect((e as ApiError).status).toBe(422);
        expect((e as ApiError).code).toBe("validation_failed");
      }
    }
  });

  it("allows NAT64 with a public embedded IPv4 address", () => {
    expect(assertSafeSourceUrl("https://[64:ff9b::8.8.8.8]/image.png").hostname).toBe("[64:ff9b::808:808]");
  });

  it("blocks file:///etc/passwd", () => {
    expect(() => assertSafeSourceUrl("file:///etc/passwd")).toThrow(ApiError);
  });

  it("blocks redirect to 127.0.0.1", async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "https://example.com/img.png") {
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/private.png" } });
      }
      return new Response("ok", { status: 200 });
    };
    await expect(fetchSafeMediaBytes("https://example.com/img.png", { fetchFn })).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
    });
  });
});

async function insertArticle(id: string, opts?: { deletedAt?: string | null }) {
  const now = "2026-01-01T00:00:00.000Z";
  await env.DB.prepare(
    `INSERT INTO articles (id, translation_key, locale, slug, title, body_markdown, status, preview_token, created_at, updated_at, deleted_at)
     VALUES (?1, ?1, 'en', ?2, 'T', 'body', 'draft', 'tok-' || ?1, ?3, ?3, ?4)`,
  )
    .bind(id, `slug-${id}`, now, opts?.deletedAt ?? null)
    .run();
}

describe("uploadMediaFromBytes / uploadMediaFromUrl", () => {
  it("requires alt (422)", async () => {
    const png = makePng(1, 1);
    await expect(uploadMediaFromBytes(env.DB, env.MEDIA, { bytes: png, alt: "" })).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
    });
    await expect(uploadMediaFromBytes(env.DB, env.MEDIA, { bytes: png, alt: "   " })).rejects.toMatchObject({
      status: 422,
      code: "validation_failed",
    });
  });

  it("dedupes by SHA-256, returns existing record, stores in R2 under media/<sha256>.<ext>", async () => {
    const png = makePng(10, 20);
    const sha = await sha256Hex(png);
    const first = await uploadMediaFromBytes(env.DB, env.MEDIA, { bytes: png, alt: "first", now: new Date("2026-01-01T00:00:00.000Z") });
    expect(first.deduplicated).toBe(false);
    expect(first.media.sha256).toBe(sha);
    expect(first.media.r2Key).toBe(`media/${sha}.png`);
    expect(first.media.url).toBe(`/media/${sha}.png`);
    expect(first.media.mime).toBe("image/png");
    expect(first.media.width).toBe(10);
    expect(first.media.height).toBe(20);

    const obj = await env.MEDIA.head(`media/${sha}.png`);
    expect(obj).not.toBeNull();

    const second = await uploadMediaFromBytes(env.DB, env.MEDIA, { bytes: png, alt: "second", now: new Date("2026-01-02T00:00:00.000Z") });
    expect(second.deduplicated).toBe(true);
    expect(second.media.id).toBe(first.media.id);
    expect(second.media.alt).toBe("first");

    const count = await env.DB.prepare("SELECT COUNT(*) AS c FROM media WHERE sha256 = ?1").bind(sha).first<{ c: number }>();
    expect(count?.c).toBe(1);
  });

  it("uploadMediaFromUrl validates alt before fetch and stores source url", async () => {
    let fetched = false;
    const fetchFn: typeof fetch = async () => {
      fetched = true;
      return new Response(makePng(2, 2) as unknown as BodyInit, { status: 200, headers: { "content-type": "image/png" } });
    };
    await expect(
      uploadMediaFromUrl(env.DB, env.MEDIA, { sourceUrl: "https://example.com/a.png", alt: "", fetchFn }),
    ).rejects.toMatchObject({ status: 422, code: "validation_failed" });
    expect(fetched).toBe(false);

    const ok = await uploadMediaFromUrl(env.DB, env.MEDIA, {
      sourceUrl: "https://example.com/a.png",
      alt: "remote",
      fetchFn,
    });
    expect(ok.media.sourceUrl).toBe("https://example.com/a.png");
    expect(ok.deduplicated).toBe(false);
  });
});

describe("deleteMedia", () => {
  it("returns 409 media_referenced when referenced by article_media", async () => {
    const png = makePng(3, 4);
    const { media } = await uploadMediaFromBytes(env.DB, env.MEDIA, { bytes: png, alt: "cover" });
    await insertArticle("a1");
    await env.DB.prepare("INSERT INTO article_media (article_id, media_id) VALUES (?1, ?2)").bind("a1", media.id).run();

    await expect(deleteMedia(env.DB, env.MEDIA, media.id)).rejects.toMatchObject({
      status: 409,
      code: "media_referenced",
    });
    try {
      await deleteMedia(env.DB, env.MEDIA, media.id);
    } catch (e) {
      expect((e as ApiError).details?.article_ids).toEqual(["a1"]);
    }

    // still exists
    const row = await env.DB.prepare("SELECT id FROM media WHERE id = ?1").bind(media.id).first();
    expect(row).not.toBeNull();
  });

  it("deletes from D1 and R2 when unreferenced", async () => {
    const png = makePng(5, 6);
    const { media } = await uploadMediaFromBytes(env.DB, env.MEDIA, { bytes: png, alt: "orphan" });
    expect(await env.MEDIA.head(media.r2Key)).not.toBeNull();

    const res = await deleteMedia(env.DB, env.MEDIA, media.id);
    expect(res).toEqual({ deleted: true });

    const row = await env.DB.prepare("SELECT id FROM media WHERE id = ?1").bind(media.id).first();
    expect(row).toBeNull();
    expect(await env.MEDIA.head(media.r2Key)).toBeNull();
  });
});

describe("runMediaGc", () => {
  it("deletes old unreferenced media, preserves recent and referenced", async () => {
    const now = new Date("2026-02-01T00:00:00.000Z");

    const oldBytes = makePng(1, 1);
    const recentBytes = makePng(2, 2);
    const referencedBytes = makePng(3, 3);

    const old = await uploadMediaFromBytes(env.DB, env.MEDIA, {
      bytes: oldBytes,
      alt: "old",
      now: new Date("2025-12-01T00:00:00.000Z"),
    });
    const recent = await uploadMediaFromBytes(env.DB, env.MEDIA, {
      bytes: recentBytes,
      alt: "recent",
      now: new Date("2026-01-20T00:00:00.000Z"),
    });
    const referenced = await uploadMediaFromBytes(env.DB, env.MEDIA, {
      bytes: referencedBytes,
      alt: "referenced",
      now: new Date("2025-12-01T00:00:00.000Z"),
    });

    // Mark old and referenced as unreferenced since long ago (upload set unreferenced_since=now)
    await env.DB.prepare("UPDATE media SET unreferenced_since = ?1 WHERE id IN (?2, ?3)")
      .bind("2025-12-01T00:00:00.000Z", old.media.id, referenced.media.id)
      .run();
    // recent stays recent
    await env.DB.prepare("UPDATE media SET unreferenced_since = ?1 WHERE id = ?2")
      .bind("2026-01-20T00:00:00.000Z", recent.media.id)
      .run();

    // reference the referenced media
    await insertArticle("a1");
    await env.DB.prepare("INSERT INTO article_media (article_id, media_id) VALUES (?1, ?2)")
      .bind("a1", referenced.media.id)
      .run();

    const result = await runMediaGc(env.DB, env.MEDIA, 30, now);
    expect(result.deletedCount).toBe(1);
    expect(result.deletedIds).toEqual([old.media.id]);

    expect(await env.DB.prepare("SELECT id FROM media WHERE id = ?1").bind(old.media.id).first()).toBeNull();
    expect(await env.MEDIA.head(old.media.r2Key)).toBeNull();

    expect(await env.DB.prepare("SELECT id FROM media WHERE id = ?1").bind(recent.media.id).first()).not.toBeNull();
    expect(await env.DB.prepare("SELECT id FROM media WHERE id = ?1").bind(referenced.media.id).first()).not.toBeNull();
  });
});
