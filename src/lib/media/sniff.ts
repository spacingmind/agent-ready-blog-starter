import { ApiError } from "../api/errors";

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

export interface SniffedImage {
  mime: "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/avif";
  ext: "jpg" | "png" | "webp" | "gif" | "avif";
  width: number | null;
  height: number | null;
}

const UNSUPPORTED = "Unsupported media type (allowed: JPEG, PNG, WebP, GIF, AVIF)";

function unsupported(): ApiError {
  return new ApiError(415, "unsupported_media", UNSUPPORTED);
}

function b(bytes: Uint8Array, i: number): number {
  return bytes[i] ?? 0;
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((b(bytes, offset) << 24) |
      (b(bytes, offset + 1) << 16) |
      (b(bytes, offset + 2) << 8) |
      b(bytes, offset + 3)) >>>
    0
  );
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return b(bytes, offset) | (b(bytes, offset + 1) << 8);
}

function readU24LE(bytes: Uint8Array, offset: number): number {
  return b(bytes, offset) | (b(bytes, offset + 1) << 8) | (b(bytes, offset + 2) << 16);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (b(bytes, offset) | (b(bytes, offset + 1) << 8) | (b(bytes, offset + 2) << 16) | (b(bytes, offset + 3) << 24)) >>> 0;
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    b(bytes, 0) === 0x89 &&
    b(bytes, 1) === 0x50 &&
    b(bytes, 2) === 0x4e &&
    b(bytes, 3) === 0x47 &&
    b(bytes, 4) === 0x0d &&
    b(bytes, 5) === 0x0a &&
    b(bytes, 6) === 0x1a &&
    b(bytes, 7) === 0x0a
  );
}

function parsePng(bytes: Uint8Array): SniffedImage {
  // 8-byte signature + 4-byte length + 4-byte "IHDR" + 13-byte IHDR data
  if (bytes.length < 24) throw unsupported();
  const chunkLen = readU32BE(bytes, 8);
  const type =
    String.fromCharCode(b(bytes, 12)) +
    String.fromCharCode(b(bytes, 13)) +
    String.fromCharCode(b(bytes, 14)) +
    String.fromCharCode(b(bytes, 15));
  if (type !== "IHDR" || chunkLen < 13) throw unsupported();
  const width = readU32BE(bytes, 16);
  const height = readU32BE(bytes, 20);
  if (width === 0 || height === 0) throw unsupported();
  return { mime: "image/png", ext: "png", width, height };
}

function isGif(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  const head =
    String.fromCharCode(b(bytes, 0)) +
    String.fromCharCode(b(bytes, 1)) +
    String.fromCharCode(b(bytes, 2)) +
    String.fromCharCode(b(bytes, 3)) +
    String.fromCharCode(b(bytes, 4)) +
    String.fromCharCode(b(bytes, 5));
  return head === "GIF87a" || head === "GIF89a";
}

function parseGif(bytes: Uint8Array): SniffedImage {
  if (bytes.length < 10) throw unsupported();
  const width = readU16LE(bytes, 6);
  const height = readU16LE(bytes, 8);
  if (width === 0 || height === 0) throw unsupported();
  return { mime: "image/gif", ext: "gif", width, height };
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && b(bytes, 0) === 0xff && b(bytes, 1) === 0xd8 && b(bytes, 2) === 0xff;
}

function isSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function parseJpeg(bytes: Uint8Array): SniffedImage {
  let i = 2;
  while (i < bytes.length) {
    if (b(bytes, i) !== 0xff) {
      i += 1;
      continue;
    }
    while (i < bytes.length && b(bytes, i) === 0xff) i += 1;
    if (i >= bytes.length) break;
    const marker = b(bytes, i);
    i += 1;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    if (marker === 0xda) break; // SOS - image data follows
    if (i + 1 >= bytes.length) throw unsupported();
    const len = (b(bytes, i) << 8) | b(bytes, i + 1);
    if (len < 2) throw unsupported();
    if (isSofMarker(marker)) {
      // len(2) + precision(1) + height(2) + width(2)
      if (i + 7 >= bytes.length) throw unsupported();
      const height = (b(bytes, i + 3) << 8) | b(bytes, i + 4);
      const width = (b(bytes, i + 5) << 8) | b(bytes, i + 6);
      if (width === 0 || height === 0) throw unsupported();
      return { mime: "image/jpeg", ext: "jpg", width, height };
    }
    i += len;
  }
  throw unsupported();
}

function isWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    b(bytes, 0) === 0x52 && // R
    b(bytes, 1) === 0x49 && // I
    b(bytes, 2) === 0x46 && // F
    b(bytes, 3) === 0x46 && // F
    b(bytes, 8) === 0x57 && // W
    b(bytes, 9) === 0x45 && // E
    b(bytes, 10) === 0x42 && // B
    b(bytes, 11) === 0x50 // P
  );
}

function parseWebp(bytes: Uint8Array): SniffedImage {
  // Walk chunks after the 12-byte RIFF header
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type =
      String.fromCharCode(b(bytes, offset)) +
      String.fromCharCode(b(bytes, offset + 1)) +
      String.fromCharCode(b(bytes, offset + 2)) +
      String.fromCharCode(b(bytes, offset + 3));
    const chunkSize = readU32LE(bytes, offset + 4);
    const data = offset + 8;
    if (type === "VP8X") {
      if (chunkSize < 10 || data + 10 > bytes.length) throw unsupported();
      const width = readU24LE(bytes, data + 4) + 1;
      const height = readU24LE(bytes, data + 7) + 1;
      if (width <= 0 || height <= 0) throw unsupported();
      return { mime: "image/webp", ext: "webp", width, height };
    }
    if (type === "VP8L") {
      if (chunkSize < 5 || data + 5 > bytes.length) throw unsupported();
      if (b(bytes, data) !== 0x2f) throw unsupported();
      const bits = readU32LE(bytes, data + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width <= 0 || height <= 0) throw unsupported();
      return { mime: "image/webp", ext: "webp", width, height };
    }
    if (type === "VP8 ") {
      // Lossy bitstream: 3-byte frame tag + 3-byte keyframe start + 2 width + 2 height
      if (chunkSize < 10 || data + 10 > bytes.length) throw unsupported();
      // keyframe start code 0x9d 0x01 0x2a at data+3
      if (b(bytes, data + 3) !== 0x9d || b(bytes, data + 4) !== 0x01 || b(bytes, data + 5) !== 0x2a) {
        throw unsupported();
      }
      const width = readU16LE(bytes, data + 6) & 0x3fff;
      const height = readU16LE(bytes, data + 8) & 0x3fff;
      if (width === 0 || height === 0) throw unsupported();
      return { mime: "image/webp", ext: "webp", width, height };
    }
    const padded = chunkSize + (chunkSize % 2);
    offset = data + padded;
    if (padded < chunkSize) break; // overflow guard
  }
  throw unsupported();
}

function ascii4(bytes: Uint8Array, offset: number): string {
  return (
    String.fromCharCode(b(bytes, offset)) +
    String.fromCharCode(b(bytes, offset + 1)) +
    String.fromCharCode(b(bytes, offset + 2)) +
    String.fromCharCode(b(bytes, offset + 3))
  );
}

function isAvif(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (ascii4(bytes, 4) !== "ftyp") return false;
  const boxSize = readU32BE(bytes, 0);
  const end = boxSize >= 8 ? Math.min(boxSize, bytes.length) : bytes.length;
  for (let i = 8; i + 4 <= end; i += 4) {
    const brand = ascii4(bytes, i);
    if (brand === "avif" || brand === "avis") return true;
  }
  return false;
}

function findIspe(bytes: Uint8Array, offset: number, end: number, depth: number): { width: number; height: number } | null {
  if (depth > 8) return null;
  let i = offset;
  while (i + 8 <= end && i + 8 <= bytes.length) {
    let size = readU32BE(bytes, i);
    const type = ascii4(bytes, i + 4);
    let header = 8;
    if (size === 1) {
      if (i + 16 > end) return null;
      // 64-bit size - unlikely for images we care about; read low 32 bits if high is 0
      const hi = readU32BE(bytes, i + 8);
      const lo = readU32BE(bytes, i + 12);
      if (hi !== 0) return null;
      size = lo;
      header = 16;
    } else if (size === 0) {
      size = end - i;
    }
    if (size < header) return null;
    const boxEnd = Math.min(i + size, end, bytes.length);
    if (type === "ispe") {
      // FullBox: version(1) + flags(3) + width(4) + height(4)
      const payload = i + header;
      if (payload + 12 <= boxEnd) {
        const width = readU32BE(bytes, payload + 4);
        const height = readU32BE(bytes, payload + 8);
        if (width > 0 && height > 0) return { width, height };
      }
      return null;
    }
    // Container boxes that may hold ispe: meta, iprp, ipco, ipcd? meta has 4 extra bytes
    if (type === "meta" || type === "iprp" || type === "ipco") {
      const childOffset = type === "meta" ? i + header + 4 : i + header;
      const found = findIspe(bytes, childOffset, boxEnd, depth + 1);
      if (found) return found;
    }
    i += size;
  }
  return null;
}

function parseAvif(bytes: Uint8Array): SniffedImage {
  const dims = findIspe(bytes, 0, bytes.length, 0);
  return { mime: "image/avif", ext: "avif", width: dims?.width ?? null, height: dims?.height ?? null };
}

function isSvgLike(bytes: Uint8Array): boolean {
  // Check first few hundred bytes for <svg or <?xml (case-insensitive-ish for tags)
  const limit = Math.min(bytes.length, 512);
  let text = "";
  for (let i = 0; i < limit; i += 1) text += String.fromCharCode(b(bytes, i));
  const trimmed = text.trimStart().toLowerCase();
  return trimmed.startsWith("<svg") || trimmed.startsWith("<?xml") || trimmed.startsWith("<!doctype svg");
}

export function sniffAndValidateImage(bytes: Uint8Array): SniffedImage {
  if (bytes.length === 0) {
    throw new ApiError(422, "validation_failed", "Image is empty");
  }
  if (bytes.length > MAX_MEDIA_BYTES) {
    throw new ApiError(413, "too_large", `Image exceeds ${MAX_MEDIA_BYTES} bytes`);
  }

  if (isPng(bytes)) return parsePng(bytes);
  if (isGif(bytes)) return parseGif(bytes);
  if (isJpeg(bytes)) return parseJpeg(bytes);
  if (isWebp(bytes)) return parseWebp(bytes);
  if (isAvif(bytes)) return parseAvif(bytes);

  if (isSvgLike(bytes)) throw unsupported();
  // Also reject other obvious text/xml/svg declarations further in
  if (isSvgLike(bytes.subarray(0, Math.min(bytes.length, 1024)))) throw unsupported();

  throw unsupported();
}
