import type { Article } from "../content/types";
import { articlePath, articleExcerpt } from "../http";
import type { SiteConfig } from "../i18n";

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  alternates?: Array<{ locale: string; href: string }>;
  image?: { loc: string; title?: string };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function rfc822(date: string): string {
  return new Date(date).toUTCString();
}

function atomDate(date: string): string {
  return new Date(date).toISOString();
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildRobotsTxt(
  site: SiteConfig,
  opts?: { contentSignal?: string; aiBotsPolicy?: string },
): string {
  const contentSignal = opts?.contentSignal ?? "search=yes, ai-train=yes, ai-input=yes";
  const aiBotsPolicy = opts?.aiBotsPolicy ?? "allow";
  const botRule = aiBotsPolicy === "disallow" ? "Disallow: /" : "Allow: /";
  const aiBots = ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "CCBot", "Applebot-Extended"];

  const lines: string[] = [
    "User-agent: *",
    `Content-Signal: ${contentSignal}`,
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /preview/",
    "",
  ];

  for (const bot of aiBots) {
    lines.push(`User-agent: ${bot}`);
    lines.push(botRule);
    lines.push("");
  }

  lines.push(`Sitemap: ${site.url}/sitemap.xml`);
  lines.push("");
  return lines.join("\n");
}

export function buildSitemapXml(_site: SiteConfig, entries: SitemapEntry[]): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ];

  for (const entry of entries) {
    lines.push("  <url>");
    lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    if (entry.alternates) {
      for (const alt of entry.alternates) {
        lines.push(
          `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.locale)}" href="${escapeXml(alt.href)}" />`,
        );
      }
    }
    if (entry.image) {
      lines.push("    <image:image>");
      lines.push(`      <image:loc>${escapeXml(entry.image.loc)}</image:loc>`);
      if (entry.image.title) {
        lines.push(`      <image:title>${escapeXml(entry.image.title)}</image:title>`);
      }
      lines.push("    </image:image>");
    }
    lines.push("  </url>");
  }

  lines.push("</urlset>");
  lines.push("");
  return lines.join("\n");
}

export function buildRssXml(site: SiteConfig, locale: string, articles: Article[]): string {
  const feedUrl = `${site.url}/${locale}/rss.xml`;
  const blogUrl = `${site.url}/${locale}/blog`;
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(site.name)}</title>`,
    `    <link>${escapeXml(blogUrl)}</link>`,
    `    <description>${escapeXml(`${site.name} - ${locale}`)}</description>`,
    `    <language>${escapeXml(locale)}</language>`,
    `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
  ];

  for (const article of articles) {
    const url = `${site.url}${articlePath(article.locale, article.slug)}`;
    lines.push("    <item>");
    lines.push(`      <title>${escapeXml(article.title)}</title>`);
    lines.push(`      <link>${escapeXml(url)}</link>`);
    lines.push(`      <guid>${escapeXml(url)}</guid>`);
    if (article.publishedAt) {
      lines.push(`      <pubDate>${escapeXml(rfc822(article.publishedAt))}</pubDate>`);
    }
    lines.push(`      <description>${escapeXml(articleExcerpt(article))}</description>`);
    for (const tag of article.tags) {
      lines.push(`      <category>${escapeXml(tag)}</category>`);
    }
    lines.push("    </item>");
  }

  lines.push("  </channel>");
  lines.push("</rss>");
  lines.push("");
  return lines.join("\n");
}

export function buildAtomXml(site: SiteConfig, locale: string, articles: Article[]): string {
  const feedUrl = `${site.url}/${locale}/atom.xml`;
  const blogUrl = `${site.url}/${locale}/blog`;
  const updated = articles
    .map((a) => a.updatedAt)
    .sort()
    .at(-1);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(locale)}">`,
    `  <id>${escapeXml(blogUrl)}</id>`,
    `  <title>${escapeXml(site.name)}</title>`,
    `  <link rel="self" href="${escapeXml(feedUrl)}" type="application/atom+xml" />`,
    `  <link rel="alternate" href="${escapeXml(blogUrl)}" />`,
    `  <updated>${escapeXml(atomDate(updated ?? new Date(0).toISOString()))}</updated>`,
  ];

  for (const article of articles) {
    const url = `${site.url}${articlePath(article.locale, article.slug)}`;
    lines.push("  <entry>");
    lines.push(`    <id>${escapeXml(url)}</id>`);
    lines.push(`    <title>${escapeXml(article.title)}</title>`);
    lines.push(`    <link rel="alternate" href="${escapeXml(url)}" />`);
    lines.push(`    <updated>${escapeXml(atomDate(article.updatedAt))}</updated>`);
    if (article.publishedAt) {
      lines.push(`    <published>${escapeXml(atomDate(article.publishedAt))}</published>`);
    }
    lines.push(`    <summary>${escapeXml(articleExcerpt(article))}</summary>`);
    if (article.author) {
      lines.push("    <author>");
      lines.push(`      <name>${escapeXml(article.author)}</name>`);
      lines.push("    </author>");
    }
    lines.push("  </entry>");
  }

  lines.push("</feed>");
  lines.push("");
  return lines.join("\n");
}

export function buildLlmsTxt(site: SiteConfig, byLocale: Record<string, Article[]>): string {
  const lines: string[] = [
    `# ${site.name}`,
    "",
    "## Discovery",
    "",
    `- Sitemap: ${site.url}/sitemap.xml`,
    `- MCP: ${site.url}/mcp`,
    `- MCP Server Card: ${site.url}/.well-known/mcp/server-card.json`,
    `- AI Catalog: ${site.url}/.well-known/ai-catalog.json`,
    `- API Catalog: ${site.url}/.well-known/api-catalog`,
    `- Agent Skills: ${site.url}/.well-known/agent-skills/index.json`,
    `- OpenAPI: ${site.url}/api/v1/openapi.json`,
    `- Full content: ${site.url}/llms-full.txt`,
    "",
  ];

  for (const locale of site.locales) {
    const articles = byLocale[locale] ?? [];
    lines.push(`## ${locale}`);
    lines.push("");
    for (const article of articles) {
      const htmlUrl = `${site.url}${articlePath(article.locale, article.slug)}`;
      const mdUrl = `${htmlUrl}.md`;
      const excerpt = articleExcerpt(article).replace(/\s+/g, " ").trim();
      lines.push(`- [${article.title}](${htmlUrl}) ([markdown](${mdUrl})): ${excerpt}`);
    }
    if (articles.length === 0) {
      lines.push("- No published articles.");
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function buildLlmsFullTxt(site: SiteConfig, byLocale: Record<string, Article[]>): string {
  const lines: string[] = [`# ${site.name}`, ""];

  for (const locale of site.locales) {
    const articles = byLocale[locale] ?? [];
    lines.push(`## ${locale}`);
    lines.push("");
    for (const article of articles) {
      const url = `${site.url}${articlePath(article.locale, article.slug)}`;
      lines.push(`### ${article.title}`);
      lines.push("");
      lines.push(`- URL: ${url}`);
      if (article.publishedAt) lines.push(`- Published: ${article.publishedAt}`);
      lines.push(`- Updated: ${article.updatedAt}`);
      if (article.tags.length > 0) lines.push(`- Tags: ${article.tags.join(", ")}`);
      lines.push("");
      lines.push(article.bodyMarkdown.trim());
      lines.push("");
    }
  }

  return lines.join("\n");
}

export function buildAiCatalog(site: SiteConfig): Record<string, unknown> {
  const feeds: Record<string, { rss: string; atom: string }> = {};
  for (const locale of site.locales) {
    feeds[locale] = {
      rss: `${site.url}/${locale}/rss.xml`,
      atom: `${site.url}/${locale}/atom.xml`,
    };
  }

  return {
    name: site.name,
    url: site.url,
    locales: site.locales,
    default_locale: site.defaultLocale,
    endpoints: {
      llms_txt: `${site.url}/llms.txt`,
      llms_full_txt: `${site.url}/llms-full.txt`,
      sitemap: `${site.url}/sitemap.xml`,
      robots: `${site.url}/robots.txt`,
      mcp: `${site.url}/mcp`,
      mcp_server_card: `${site.url}/.well-known/mcp/server-card.json`,
      api_catalog: `${site.url}/.well-known/api-catalog`,
      openapi: `${site.url}/api/v1/openapi.json`,
      agent_skills: `${site.url}/.well-known/agent-skills/index.json`,
      feeds,
    },
  };
}

export function buildApiCatalog(site: SiteConfig): Record<string, unknown> {
  return {
    linkset: [
      {
        anchor: `${site.url}/api/v1`,
        "service-desc": [
          {
            href: `${site.url}/api/v1/openapi.json`,
            type: "application/openapi+json",
          },
        ],
        status: [{ href: `${site.url}/api/v1/site` }],
      },
      {
        anchor: `${site.url}/mcp`,
        "service-doc": [
          {
            href: `${site.url}/.well-known/mcp/server-card.json`,
            type: "application/json",
          },
        ],
      },
    ],
  };
}

export function buildReadThisBlogSkillMd(site: SiteConfig): string {
  const lines: string[] = [
    "---",
    "name: read-this-blog",
    `description: Read and search ${site.name} via markdown, feeds, and MCP.`,
    "---",
    "",
    `# Read ${site.name}`,
    "",
    "Use the public discovery surfaces to read this blog as an agent.",
    "",
    "## Markdown",
    "",
    "- Request an article with `Accept: text/markdown` to receive markdown.",
    "- Append `.md` to an article URL to fetch its markdown representation.",
    `- Read the site index at ${site.url}/llms.txt and full content at ${site.url}/llms-full.txt.`,
    "",
    "## Feeds",
    "",
    ...site.locales.flatMap((locale) => [
      `- ${locale} RSS: ${site.url}/${locale}/rss.xml`,
      `- ${locale} Atom: ${site.url}/${locale}/atom.xml`,
    ]),
    "",
    "## MCP",
    "",
    `- Connect to ${site.url}/mcp.`,
    "- Use `list_posts` to browse published posts.",
    "- Use `get_post` to fetch a specific post.",
    "- Use `search_posts` to find posts by query.",
    "",
  ];
  return lines.join("\n");
}

export async function buildAgentSkillsIndex(site: SiteConfig): Promise<Record<string, unknown>> {
  const skillMd = buildReadThisBlogSkillMd(site);
  const digest = await sha256Hex(skillMd);
  return {
    $schema: "https://agentskills.io/schemas/index.v0.2.0.json",
    skills: [
      {
        name: "read-this-blog",
        type: "skill-md",
        description: `Read and search ${site.name} via markdown, feeds, and MCP.`,
        url: `${site.url}/.well-known/agent-skills/read-this-blog/SKILL.md`,
        digest: `sha256:${digest}`,
      },
    ],
  };
}
