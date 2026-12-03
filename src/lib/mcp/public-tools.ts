import { ApiError } from "../api/errors";
import { serializeArticle } from "../api/http";
import type { SiteConfig } from "../i18n";
import { getPublishedBySlug, listPublished } from "../content/service";
import { listArticles } from "../content/service";
import type { McpToolDef } from "./protocol";
import { MCP_PROTOCOL_VERSION } from "./protocol";

export function buildPublicMcpTools(db: D1Database, site: SiteConfig): McpToolDef[] {
  return [
    {
      name: "list_posts",
      description: "List published articles (newest first).",
      inputSchema: {
        type: "object",
        properties: {
          locale: { type: "string" },
          tag: { type: "string" },
          limit: { type: "integer" },
        },
        additionalProperties: false,
      },
      handler: async (args) => {
        const locale = typeof args.locale === "string" ? args.locale : site.defaultLocale;
        const tag = typeof args.tag === "string" ? args.tag : undefined;
        const limit = typeof args.limit === "number" ? args.limit : undefined;
        const articles = (await listPublished(db, { locale, ...(tag ? { tag } : {}), ...(limit !== undefined ? { limit } : {}) })).filter((a) => !a.noindex);
        return articles.map((a) => serializeArticle(a, site.url));
      },
    },
    {
      name: "get_post",
      description: "Get a single published article by locale and slug.",
      inputSchema: {
        type: "object",
        properties: {
          locale: { type: "string" },
          slug: { type: "string" },
        },
        required: ["locale", "slug"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const locale = String(args.locale ?? "");
        const slug = String(args.slug ?? "");
        const article = await getPublishedBySlug(db, locale, slug);
        if (!article || article.noindex) throw new ApiError(404, "not_found", "not found");
        return serializeArticle(article, site.url);
      },
    },
    {
      name: "search_posts",
      description: "Search published articles by query.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          locale: { type: "string" },
          limit: { type: "integer" },
        },
        required: ["query"],
        additionalProperties: false,
      },
      handler: async (args) => {
        const query = String(args.query ?? "");
        const locale = typeof args.locale === "string" ? args.locale : undefined;
        const limit = typeof args.limit === "number" ? args.limit : undefined;
        const result = await listArticles(db, {
          includeDrafts: false,
          q: query,
          ...(locale ? { locale } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });
        return result.items.filter((a) => !a.noindex).map((a) => serializeArticle(a, site.url));
      },
    },
  ];
}

export function buildMcpServerCard(site: SiteConfig): Record<string, unknown> {
  const tools = [
    {
      name: "list_posts",
      description: "List published articles (newest first).",
      inputSchema: {
        type: "object",
        properties: { locale: { type: "string" }, tag: { type: "string" }, limit: { type: "integer" } },
        additionalProperties: false,
      },
    },
    {
      name: "get_post",
      description: "Get a single published article by locale and slug.",
      inputSchema: {
        type: "object",
        properties: { locale: { type: "string" }, slug: { type: "string" } },
        required: ["locale", "slug"],
        additionalProperties: false,
      },
    },
    {
      name: "search_posts",
      description: "Search published articles by query.",
      inputSchema: {
        type: "object",
        properties: { query: { type: "string" }, locale: { type: "string" }, limit: { type: "integer" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  ];
  return {
    name: site.name,
    version: "1.0.0",
    protocolVersion: MCP_PROTOCOL_VERSION,
    serverInfo: { name: site.name, version: "1.0.0" },
    transport: { type: "streamable-http", url: `${site.url}/mcp`, endpoint: `${site.url}/mcp` },
    endpoint: `${site.url}/mcp`,
    authentication: { required: false },
    capabilities: { tools: {} },
    tools,
  };
}