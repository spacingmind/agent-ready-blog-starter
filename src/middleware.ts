import { env } from "cloudflare:workers";
import { defineMiddleware } from "astro:middleware";
import { buildCacheKey, getDefaultCache, PUBLIC_CACHE_CONTROL } from "./lib/agent/cache";
import {
  acceptsMarkdown,
  buildDiscoveryLinkHeaders,
  markdownResponse,
  renderArticleMarkdown,
  renderBlogIndexMarkdown,
} from "./lib/agent/markdown-response";
import { listPublished, resolveSlug } from "./lib/content/service";
import { articlePath, blogPath } from "./lib/http";
import { getSiteConfig, isLocale } from "./lib/i18n";
import { THEME_INIT_CSP_HASH } from "./lib/theme-script";

const contentSecurityPolicy = [
  "default-src 'self'", // Keep unlisted resource types on this origin.
  `script-src 'self' ${THEME_INIT_CSP_HASH}`, // Only same-origin static scripts + hashed no-flash theme init.
  "img-src 'self' data: https:", // Permit local media, inline images, and HTTPS images in posts.
  "style-src 'self' 'unsafe-inline'", // Astro inlines small stylesheets in built HTML.
  "frame-ancestors 'none'", // Prevent other documents from framing the blog.
  "base-uri 'none'", // Prevent injected base URLs from changing relative links.
  "form-action 'self'", // Restrict any form submission to this origin.
].join("; ");

const STATIC_MACHINE_PREFIXES = new Set([
  "api",
  "content",
  "media",
  "mcp",
  ".well-known",
  "set-locale",
  "robots.txt",
  "sitemap.xml",
  "llms.txt",
  "llms-full.txt",
  "webmcp.js",
  "ui.js",
  "images",
]);

function applySecurityHeaders(headers: Headers): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  headers.set("X-Frame-Options", "DENY");
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, request } = context;
  const site = getSiteConfig(env, url.origin);
  const method = request.method;

  // Serve optional IndexNow verification key file at /{INDEXNOW_KEY}.txt
  if (env.INDEXNOW_KEY && url.pathname === `/${env.INDEXNOW_KEY}.txt` && (method === "GET" || method === "HEAD")) {
    const res = new Response(method === "HEAD" ? null : env.INDEXNOW_KEY, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
    applySecurityHeaders(res.headers);
    return res;
  }

  const parts = url.pathname.replace(/\/+$/, "").split("/").map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  });
  const prefix = parts[1]?.toLowerCase() ?? "";
  const preview = prefix === "preview";
  const locale = isLocale(site, prefix) ? prefix : undefined;
  const isFeedRoute = locale !== undefined && parts.length === 3 && /^(rss|atom)\.xml$/i.test(parts[2] ?? "");
  const isMarkdownExtIndex = locale !== undefined && parts.length === 3 && parts[2]?.toLowerCase() === "blog.md";
  const isMarkdownExtArticle =
    locale !== undefined &&
    parts.length === 4 &&
    parts[2]?.toLowerCase() === "blog" &&
    (parts[3] ?? "").toLowerCase().endsWith(".md") &&
    (parts[3] ?? "").length > 3;

  const publicBlogIndex = locale !== undefined && parts.length === 3 && parts[2]?.toLowerCase() === "blog";
  const publicBlogArticle =
    locale !== undefined &&
    parts.length === 4 &&
    parts[2]?.toLowerCase() === "blog" &&
    !isMarkdownExtArticle;
  const publicBlog =
    locale !== undefined &&
    parts[2]?.toLowerCase() === "blog" &&
    !isMarkdownExtArticle &&
    (parts.length <= 4 || (parts.length === 5 && /^(page|tag)$/i.test(parts[3] ?? "")));

  const machineRoute = STATIC_MACHINE_PREFIXES.has(prefix) || isFeedRoute;
  const pageRoute =
    !machineRoute &&
    (!!locale || publicBlog || isMarkdownExtIndex || isMarkdownExtArticle || preview || prefix === "blog" || prefix === "404" || !prefix);

  // Method check for page routes
  if (pageRoute && method !== "GET" && method !== "HEAD") {
    const res = new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    applySecurityHeaders(res.headers);
    return res;
  }

  // Handle explicit .md URLs and Accept: text/markdown negotiation on public blog routes
  const wantsMarkdown =
    (isMarkdownExtIndex || isMarkdownExtArticle) ||
    ((publicBlogIndex || publicBlogArticle) && acceptsMarkdown(request.headers.get("accept")));

  if (wantsMarkdown && locale && (method === "GET" || method === "HEAD")) {
    const cache = getDefaultCache();
    const cacheKey = cache ? buildCacheKey(request, "markdown") : null;
    if (cache && cacheKey) {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const res = new Response(method === "HEAD" ? null : hit.body, hit);
        applySecurityHeaders(res.headers);
        return res;
      }
    }

    let mdRes: Response;
    if (isMarkdownExtIndex || publicBlogIndex) {
      const articles = (await listPublished(env.DB, { locale, limit: 50 })).filter((a) => !a.noindex);
      const md = renderBlogIndexMarkdown(site, locale, articles);
      const link = buildDiscoveryLinkHeaders(site, {
        markdownAlternate: new URL(`${blogPath(locale)}.md`, site.url).href,
      });
      mdRes = markdownResponse(md, { "Cache-Control": PUBLIC_CACHE_CONTROL, Link: link });
    } else {
      const rawSlug = isMarkdownExtArticle ? (parts[3] ?? "").slice(0, -3).toLowerCase() : (parts[3] ?? "").toLowerCase();
      const resolved = await resolveSlug(env.DB, locale, rawSlug);
      if (resolved.kind === "redirect") {
        const dest = `${articlePath(locale, resolved.slug)}${isMarkdownExtArticle ? ".md" : ""}`;
        mdRes = new Response(null, { status: 301, headers: { Location: dest, Vary: "Accept" } });
      } else if (resolved.kind === "gone") {
        mdRes = new Response("Gone", { status: 410, headers: { "Content-Type": "text/plain; charset=utf-8", Vary: "Accept" } });
      } else if (resolved.kind === "missing" || (resolved.kind === "article" && resolved.article.noindex)) {
        mdRes = new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", Vary: "Accept" } });
      } else {
        const md = renderArticleMarkdown(site, resolved.article);
        const link = buildDiscoveryLinkHeaders(site, {
          markdownAlternate: new URL(`${articlePath(locale, resolved.article.slug)}.md`, site.url).href,
        });
        mdRes = markdownResponse(md, { "Cache-Control": PUBLIC_CACHE_CONTROL, Link: link });
      }
    }

    applySecurityHeaders(mdRes.headers);
    if (cache && cacheKey && mdRes.status === 200) {
      await cache.put(cacheKey, mdRes.clone()).catch(() => undefined);
    }
    return method === "HEAD" ? new Response(null, { status: mdRes.status, headers: mdRes.headers }) : mdRes;
  }

  let target: string | undefined;
  // Match public route shapes before normalizing. Preview tokens are case-sensitive.
  if (prefix === "blog" && parts.length <= 3) {
    target = blogPath(site.defaultLocale) + (parts[2] ? `/${encodeURIComponent(parts[2].toLowerCase())}` : "");
  } else if (locale && publicBlog) {
    target = parts.map((part) => encodeURIComponent(part.toLowerCase())).join("/");
  } else if (preview && parts.length === 3) {
    target = `/preview/${url.pathname.split("/")[2]}`;
  }

  const cacheablePublicPage =
    (method === "GET" || method === "HEAD") &&
    locale !== undefined &&
    publicBlog &&
    !preview &&
    (!target || target === url.pathname);

  const cache = cacheablePublicPage ? getDefaultCache() : null;
  const cacheKey = cache ? buildCacheKey(request, "html") : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(method === "HEAD" ? null : hit.body, hit);
      applySecurityHeaders(res.headers);
      return res;
    }
  }

  let response: Response;
  if (target && target !== url.pathname) {
    response = new Response(null, { status: 301, headers: { Location: target + url.search } });
  } else {
    const downstream = await next();
    // An endpoint may return a fetch response with immutable headers.
    response = new Response(downstream.body, downstream);
  }

  const headers = response.headers;
  if (headers.get("Content-Type")?.startsWith("text/html")) {
    headers.set("Content-Security-Policy", contentSecurityPolicy);
    if (locale && publicBlog && response.ok && !preview) {
      // Never set Set-Cookie on cacheable public HTML responses!
      headers.delete("Set-Cookie");
      headers.set("Cache-Control", PUBLIC_CACHE_CONTROL);
      if (publicBlogIndex || publicBlogArticle) {
        const existingVary = headers.get("Vary");
        headers.set("Vary", existingVary ? `${existingVary}, Accept` : "Accept");
        const mdAlt = publicBlogIndex
          ? new URL(`${blogPath(locale)}.md`, site.url).href
          : new URL(`${articlePath(locale, (parts[3] ?? "").toLowerCase())}.md`, site.url).href;
        headers.set("Link", buildDiscoveryLinkHeaders(site, { markdownAlternate: mdAlt }));
      } else {
        headers.set("Link", buildDiscoveryLinkHeaders(site));
      }
    }
  }
  if (preview) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("Cache-Control", "private, no-store");
  }

  applySecurityHeaders(headers);

  if (cache && cacheKey && response.status === 200 && !headers.has("Set-Cookie")) {
    await cache.put(cacheKey, response.clone()).catch(() => undefined);
  }

  return response;
});
