import type { Article } from "../content/types";
import type { SiteConfig } from "../i18n";

export function acceptsMarkdown(acceptHeader: string | null): boolean {
  if (!acceptHeader) return false;
  const entries = acceptHeader
    .split(",")
    .map((part) => {
      const [mimeRaw, ...params] = part.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
      const rawQ = qParam ? Number.parseFloat(qParam.slice(2)) : 1;
      const q = Number.isNaN(rawQ) ? 1 : rawQ;
      return { mime: (mimeRaw ?? "").trim().toLowerCase(), q };
    })
    .filter((e) => e.mime.length > 0);

  const markdown = entries.find((e) => e.mime === "text/markdown");
  if (!markdown || markdown.q <= 0) return false;

  const html = entries.find((e) => e.mime === "text/html");
  if (html && markdown.q < html.q) return false;

  // */* alone never counts as an explicit text/markdown request.
  if (entries.length === 1 && entries[0]?.mime === "*/*") return false;

  return true;
}

export function estimateMarkdownTokens(markdown: string): number {
  return Math.max(1, Math.ceil(markdown.length / 4));
}

function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return String(value);
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return `[${value.map(yamlScalar).join(", ")}]`;
  }
  return JSON.stringify(String(value));
}

export function renderArticleMarkdown(site: SiteConfig, article: Article): string {
  const lines: string[] = [];
  lines.push("---");
  lines.push(`title: ${yamlScalar(article.title)}`);
  lines.push(`description: ${yamlScalar(article.description)}`);
  lines.push(`slug: ${yamlScalar(article.slug)}`);
  lines.push(`locale: ${yamlScalar(article.locale)}`);
  lines.push(`author: ${yamlScalar(article.author)}`);
  lines.push(`publishedAt: ${yamlScalar(article.publishedAt)}`);
  lines.push(`updatedAt: ${yamlScalar(article.updatedAt)}`);
  lines.push(`tags: ${yamlScalar(article.tags)}`);
  lines.push(`noindex: ${yamlScalar(article.noindex)}`);
  lines.push(`url: ${yamlScalar(new URL(`/${article.locale}/blog/${article.slug}`, site.url).href)}`);
  lines.push("---");
  lines.push("");
  lines.push(`# ${article.title}`);
  lines.push("");
  lines.push(article.bodyMarkdown.trim());
  lines.push("");
  return lines.join("\n");
}

export function renderBlogIndexMarkdown(
  site: SiteConfig,
  locale: string,
  articles: Article[],
): string {
  const lines: string[] = [];
  lines.push("---");
  lines.push(`title: ${yamlScalar(`${site.name} — Blog`)}`);
  lines.push(`locale: ${yamlScalar(locale)}`);
  lines.push(`url: ${yamlScalar(new URL(`/${locale}/blog`, site.url).href)}`);
  lines.push("---");
  lines.push("");
  lines.push(`# ${site.name} — Blog`);
  lines.push("");
  for (const article of articles) {
    lines.push(`- [${article.title}](/${locale}/blog/${article.slug}) — ${article.description}`);
  }
  lines.push("");
  return lines.join("\n");
}

export function markdownResponse(
  markdown: string,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers();
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  headers.set("Vary", "Accept");
  headers.set("x-markdown-tokens", String(estimateMarkdownTokens(markdown)));
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(markdown, { status: 200, headers });
}

export function buildDiscoveryLinkHeaders(
  site: SiteConfig,
  opts?: { markdownAlternate?: string },
): string {
  const links: string[] = [];
  links.push(`<${site.url}/.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"`);
  links.push(`<${site.url}/llms.txt>; rel="describedby"; type="text/plain"`);
  links.push(`<${site.url}/.well-known/mcp/server-card.json>; rel="server-card"; type="application/json"`);
  links.push(`<${site.url}/api/v1/openapi.json>; rel="service-desc"; type="application/openapi+json"`);
  if (opts?.markdownAlternate) {
    links.push(`<${opts.markdownAlternate}>; rel="alternate"; type="text/markdown"`);
  }
  return links.join(", ");
}