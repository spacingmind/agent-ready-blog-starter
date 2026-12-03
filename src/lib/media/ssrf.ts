import { ApiError } from "../api/errors";
import { MAX_MEDIA_BYTES } from "./sniff";

function blocked(reason: string): ApiError {
  return new ApiError(422, "validation_failed", `Blocked source_url: ${reason}`);
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (h === "localhost" || h === "metadata" || h === "metadata.google.internal" || h === "0") return true;
  if (h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  return false;
}

function parseIPv4(raw: string): number | null {
  const s = raw.trim();
  if (s.length === 0) return null;

  // Single integer form: decimal, hex (0x...), or octal (0...)
  if (/^[0-9]+$/.test(s) || /^0x[0-9a-f]+$/i.test(s)) {
    let value: bigint;
    if (/^0x[0-9a-f]+$/i.test(s)) {
      value = BigInt(s);
    } else if (s.length > 1 && s.startsWith("0")) {
      // Octal if all digits 0-7, else decimal
      if (/^0[0-7]+$/.test(s)) {
        value = parseOctalBigInt(s.slice(1));
      } else if (/^[0-9]+$/.test(s)) {
        value = BigInt(s);
      } else {
        return null;
      }
    } else {
      value = BigInt(s);
    }
    if (value < 0n || value > 0xffffffffn) return null;
    return Number(value);
  }

  const parts = s.split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (part.length === 0) return null;
    let n: number;
    if (/^0x[0-9a-f]+$/i.test(part)) {
      n = Number.parseInt(part.slice(2), 16);
    } else if (part.length > 1 && part.startsWith("0")) {
      if (!/^0[0-7]+$/.test(part)) return null;
      n = Number.parseInt(part.slice(1), 8);
    } else if (/^[0-9]+$/.test(part)) {
      n = Number.parseInt(part, 10);
    } else {
      return null;
    }
    if (!Number.isFinite(n) || n < 0) return null;
    nums.push(n);
  }

  // Normalize: 1 part = a, 2 parts = a.b (b 24-bit), 3 parts = a.b.c (c 16-bit), 4 parts = a.b.c.d
  let addr: number;
  if (nums.length === 1) {
    const a = nums[0]!;
    if (a > 0xffffffff) return null;
    addr = a >>> 0;
  } else if (nums.length === 2) {
    const [a, b] = nums as [number, number];
    if (a > 255 || b > 0xffffff) return null;
    addr = ((a << 24) | b) >>> 0;
  } else if (nums.length === 3) {
    const [a, b2, c] = nums as [number, number, number];
    if (a > 255 || b2 > 255 || c > 0xffff) return null;
    addr = ((a << 24) | (b2 << 16) | c) >>> 0;
  } else {
    const [a, b2, c, d] = nums as [number, number, number, number];
    if (a > 255 || b2 > 255 || c > 255 || d > 255) return null;
    addr = ((a << 24) | (b2 << 16) | (c << 8) | d) >>> 0;
  }
  return addr;
}

function parseOctalBigInt(s: string): bigint {
  let v = 0n;
  for (const ch of s) {
    const d = ch.charCodeAt(0) - 48;
    v = v * 8n + BigInt(d);
  }
  return v;
}

function inCidr(addr: number, base: number, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (addr & mask) === (base & mask);
}

function isBlockedIPv4(addr: number): boolean {
  // 0.0.0.0/8
  if (inCidr(addr, 0x00000000, 8)) return true;
  // 10.0.0.0/8
  if (inCidr(addr, 0x0a000000, 8)) return true;
  // 100.64.0.0/10
  if (inCidr(addr, 0x64400000, 10)) return true;
  // 127.0.0.0/8
  if (inCidr(addr, 0x7f000000, 8)) return true;
  // 169.254.0.0/16
  if (inCidr(addr, 0xa9fe0000, 16)) return true;
  // 172.16.0.0/12
  if (inCidr(addr, 0xac100000, 12)) return true;
  // 192.0.0.0/24
  if (inCidr(addr, 0xc0000000, 24)) return true;
  // 192.168.0.0/16
  if (inCidr(addr, 0xc0a80000, 16)) return true;
  // 198.18.0.0/15
  if (inCidr(addr, 0xc6120000, 15)) return true;
  // 224.0.0.0/4 (multicast)
  if (inCidr(addr, 0xe0000000, 4)) return true;
  // 240.0.0.0/4 (reserved)
  if (inCidr(addr, 0xf0000000, 4)) return true;
  return false;
}

function stripBrackets(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) return hostname.slice(1, -1);
  return hostname;
}

function parseIPv6(raw: string): Uint16Array | null {
  const s = stripBrackets(raw.toLowerCase());
  if (s.length === 0) return null;
  // Split zone id
  const zoneIdx = s.indexOf("%");
  const addr = zoneIdx === -1 ? s : s.slice(0, zoneIdx);

  const halves = addr.split("::");
  if (halves.length > 2) return null;

  function parseSide(side: string): number[] | null {
    if (side.length === 0) return [];
    const parts = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]!;
      if (part.includes(".")) {
        // IPv4 tail
        if (i !== parts.length - 1) return null;
        const ipv4 = parseIPv4(part);
        if (ipv4 === null) return null;
        out.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        out.push(Number.parseInt(part, 16));
      }
    }
    return out;
  }

  const left = parseSide(halves[0] ?? "");
  if (!left) return null;
  if (halves.length === 1) {
    if (left.length !== 8) return null;
    return new Uint16Array(left);
  }
  const right = parseSide(halves[1] ?? "");
  if (!right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const full = [...left, ...Array<number>(missing).fill(0), ...right];
  if (full.length !== 8) return null;
  return new Uint16Array(full);
}

function isBlockedIPv6(words: Uint16Array): boolean {
  const allZero = words.every((w) => w === 0);
  if (allZero) return true; // ::
  const isLoopback = words.slice(0, 7).every((w) => w === 0) && words[7] === 1;
  if (isLoopback) return true; // ::1
  // fc00::/7 unique local
  if ((words[0]! & 0xfe00) === 0xfc00) return true;
  // fe80::/10 link-local
  if ((words[0]! & 0xffc0) === 0xfe80) return true;
  // ff00::/8 multicast
  if ((words[0]! & 0xff00) === 0xff00) return true;
  // IPv4-mapped ::ffff:x.x.x.x
  const isMapped =
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0xffff;
  if (isMapped) {
    const addr = ((words[6]! << 16) | words[7]!) >>> 0;
    if (isBlockedIPv4(addr)) return true;
  }
  // NAT64 well-known prefix 64:ff9b::/96 -> embedded IPv4 in last 32 bits
  const isNat64 =
    words[0] === 0x0064 &&
    words[1] === 0xff9b &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0;
  if (isNat64) {
    const addr = ((words[6]! << 16) | words[7]!) >>> 0;
    if (isBlockedIPv4(addr)) return true;
  }
  return false;
}

export function assertSafeSourceUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw blocked("invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw blocked("only http/https URLs are allowed");
  }
  if (url.username || url.password) {
    throw blocked("URL credentials are not allowed");
  }
  const hostname = url.hostname;
  if (isBlockedHostname(hostname)) {
    throw blocked(`hostname "${hostname}" is not allowed`);
  }
  const bare = stripBrackets(hostname);
  const ipv4 = parseIPv4(bare);
  if (ipv4 !== null) {
    if (isBlockedIPv4(ipv4)) throw blocked(`IP "${hostname}" is not allowed`);
    return url; // public IPv4 is allowed
  }
  if (bare.includes(":") || hostname.startsWith("[")) {
    const ipv6 = parseIPv6(hostname);
    if (ipv6 !== null) {
      if (isBlockedIPv6(ipv6)) throw blocked(`IP "${hostname}" is not allowed`);
      return url;
    }
  }
  // Not a raw IP - hostname checks already done; allow (DNS rebinding is out of scope for this simple check but we validated host)
  // Ensure hostname is not an empty/weird label form
  if (hostname.length === 0) throw blocked("missing hostname");
  return url;
}

export async function fetchSafeMediaBytes(
  rawUrl: string,
  opts?: { fetchFn?: typeof fetch; maxBytes?: number; timeoutMs?: number; maxRedirects?: number },
): Promise<{ bytes: Uint8Array; finalUrl: string }> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const maxBytes = opts?.maxBytes ?? MAX_MEDIA_BYTES;
  const timeoutMs = opts?.timeoutMs ?? 10_000;
  const maxRedirects = opts?.maxRedirects ?? 3;

  let current = assertSafeSourceUrl(rawUrl);
  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const res = await fetchFn(current.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "image/*,*/*;q=0.8" },
    });

    if (res.status >= 300 && res.status < 400) {
      if (redirects === maxRedirects) {
        throw new ApiError(422, "validation_failed", "Too many redirects fetching source_url");
      }
      const location = res.headers.get("location");
      if (!location) {
        throw new ApiError(422, "validation_failed", "Redirect missing Location header");
      }
      const next = new URL(location, current);
      current = assertSafeSourceUrl(next.toString());
      // drain/cancel body
      await res.body?.cancel().catch(() => undefined);
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new ApiError(422, "validation_failed", `Failed to fetch source_url: HTTP ${res.status}`);
    }

    const contentLength = res.headers.get("content-length");
    if (contentLength) {
      const n = Number(contentLength);
      if (Number.isFinite(n) && n > maxBytes) {
        await res.body?.cancel().catch(() => undefined);
        throw new ApiError(413, "too_large", `Image exceeds ${maxBytes} bytes`);
      }
    }

    const body = res.body;
    if (!body) {
      return { bytes: new Uint8Array(), finalUrl: current.toString() };
    }
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new ApiError(413, "too_large", `Image exceeds ${maxBytes} bytes`);
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes: out, finalUrl: current.toString() };
  }

  throw new ApiError(422, "validation_failed", "Too many redirects fetching source_url");
}
