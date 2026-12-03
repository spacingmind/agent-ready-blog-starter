export interface PingIndexNowOptions {
  key?: string;
  siteUrl: string;
  urls: string[];
  fetchFn?: typeof fetch;
}

export async function pingIndexNow(
  opts: PingIndexNowOptions,
): Promise<{ sent: boolean; status?: number }> {
  const { key, siteUrl, urls, fetchFn = fetch } = opts;
  if (!key || !urls || urls.length === 0) {
    return { sent: false };
  }

  const base = siteUrl.replace(/\/+$/, "");
  const host = new URL(base).host;
  const keyLocation = `${base}/${key}.txt`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchFn("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key, keyLocation, urlList: urls }),
      signal: controller.signal,
    });
    return { sent: true, status: response.status };
  } catch {
    return { sent: false };
  } finally {
    clearTimeout(timeout);
  }
}