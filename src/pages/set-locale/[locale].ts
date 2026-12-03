import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { blogPath } from "../../lib/http";
import { getSiteConfig, isLocale } from "../../lib/i18n";

function safeReturnPath(raw: string | null, fallback: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return fallback;
  }
  return raw;
}

export const GET: APIRoute = ({ params, url, cookies }) => {
  const site = getSiteConfig(env, url.origin);
  const locale = params.locale?.toLowerCase();
  if (!isLocale(site, locale)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  cookies.set("locale", locale, {
    path: "/",
    maxAge: 31_536_000,
    sameSite: "lax",
    httpOnly: true,
    secure: url.protocol === "https:",
  });
  const target = safeReturnPath(url.searchParams.get("to"), blogPath(locale));
  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
