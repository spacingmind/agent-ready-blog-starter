export const PUBLIC_CACHE_CONTROL =
  "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400";

export function getDefaultCache(): Cache | null {
  try {
    const storage = (globalThis as { caches?: { default?: Cache } }).caches;
    return storage?.default ?? null;
  } catch {
    return null;
  }
}

export function buildCacheKey(
  request: Request,
  variant: "html" | "markdown",
): Request {
  const url = new URL(request.url);
  url.searchParams.set("__format", variant);
  return new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
  });
}

export async function purgePublicUrls(
  siteUrl: string,
  paths: string[],
): Promise<void> {
  const cache = getDefaultCache();
  if (!cache) return;
  for (const path of paths) {
    const base = new URL(path, siteUrl).href;
    await cache.delete(new Request(base));
    await cache.delete(buildCacheKey(new Request(base), "html"));
    await cache.delete(buildCacheKey(new Request(base), "markdown"));
  }
}