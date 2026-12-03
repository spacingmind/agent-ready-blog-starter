# Agent readiness and SEO

## Classic SEO

- `robots.txt` with `Content-Signal` directive and per-bot AI crawler rules.
- `sitemap.xml` with `xhtml:link` alternates and image entries.
- Canonical URLs, prev/next pagination links, OG/Twitter meta, JSON-LD (`BlogPosting`, `BreadcrumbList`,
  `Organization`, `WebSite`).
- RSS 2.0 and Atom feeds per locale.
- Optional `google-site-verification` / `msvalidate.01` meta tags.
- Optional IndexNow key file + ping on publish.

## Agent-readiness surfaces

- `Accept: text/markdown` negotiation and `.md` URLs for articles and blog index, with `Vary: Accept`.
- `x-markdown-tokens` header on markdown responses.
- `llms.txt` and `llms-full.txt` (per-locale article index + full content).
- `/.well-known/ai-catalog.json` — site + endpoint catalog.
- RFC 9727 `/.well-known/api-catalog` — linkset (OpenAPI + MCP server card).
- `/.well-known/agent-skills/index.json` + `/.well-known/agent-skills/read-this-blog/SKILL.md`.
- `/.well-known/mcp/server-card.json` — public MCP server card.
- Public MCP server at `/mcp` (tools: `list_posts`, `get_post`, `search_posts`).
- Admin MCP server at `/mcp/admin` (content tools, scoped by API key).
- WebMCP bootstrap `/webmcp.js` registered in page HTML.
- Discovery `Link` headers on HTML responses (sitemap, feeds, llms, api-catalog, server-card, markdown).
- Edge caching of public pages with purge on publish.

## Lighthouse CI

`bun run lighthouse` runs Lighthouse CI against the built preview with thresholds:
SEO ≥ 0.95, performance ≥ 0.90, accessibility ≥ 0.95.