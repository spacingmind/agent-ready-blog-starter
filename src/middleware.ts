import { env } from "cloudflare:workers";
import { defineMiddleware } from "astro:middleware";
import { blogPath } from "./lib/http";
import { getSiteConfig, isLocale } from "./lib/i18n";

const contentSecurityPolicy = [
  "default-src 'self'", // Keep unlisted resource types on this origin.
  "script-src 'none'", // The server renders the blog without scripts.
  "img-src 'self' data: https:", // Permit local media, inline images, and HTTPS images in posts.
  "style-src 'self' 'unsafe-inline'", // Astro inlines small stylesheets in built HTML.
  "frame-ancestors 'none'", // Prevent other documents from framing the blog.
  "base-uri 'none'", // Prevent injected base URLs from changing relative links.
  "form-action 'self'", // Restrict any form submission to this origin.
].join("; ");

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, request, cookies } = context;
  const site = getSiteConfig(env);
  const parts = url.pathname.replace(/\/+$/, "").split("/").map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  });
  const prefix = parts[1]?.toLowerCase();
  const preview = prefix === "preview";
  const locale = isLocale(site, prefix) ? prefix : undefined;
  const publicBlog = locale !== undefined && parts[2]?.toLowerCase() === "blog" &&
    (parts.length <= 4 || (parts.length === 5 && /^(page|tag)$/i.test(parts[3] ?? "")));
  const machineRoute = prefix === "api" || prefix === "media";
  const pageRoute = !machineRoute && (!!locale || publicBlog || preview || prefix === "blog" || prefix === "404" || !prefix);
  const method = request.method;

  let target: string | undefined;
  // Match public route shapes before normalizing. Preview tokens are case-sensitive.
  if (prefix === "blog" && parts.length <= 3) {
    target = blogPath(site.defaultLocale) + (parts[2] ? `/${encodeURIComponent(parts[2].toLowerCase())}` : "");
  } else if (locale && publicBlog) {
    target = parts.map((part) => encodeURIComponent(part.toLowerCase())).join("/");
  } else if (preview && parts.length === 3) {
    target = `/preview/${url.pathname.split("/")[2]}`;
  }

  let response: Response;
  if (pageRoute && method !== "GET" && method !== "HEAD") {
    response = new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  } else if (target && target !== url.pathname) {
    response = new Response(null, { status: 301, headers: { Location: target + url.search } });
  } else {
    const downstream = await next();
    // An endpoint may return a fetch response with immutable headers.
    response = new Response(downstream.body, downstream);
  }

  const headers = response.headers;
  if (headers.get("Content-Type")?.startsWith("text/html")) {
    headers.set("Content-Security-Policy", contentSecurityPolicy);
    // Only when it changes, and never on errors: keeps cacheable pages free of Set-Cookie.
    if (locale && response.ok && cookies.get("locale")?.value !== locale) {
      cookies.set("locale", locale, { path: "/", maxAge: 31_536_000, sameSite: "lax", httpOnly: true, secure: url.protocol === "https:" });
    }
  }
  if (preview) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("Cache-Control", "private, no-store");
  }

  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  headers.set("X-Frame-Options", "DENY");
  return response;
});
