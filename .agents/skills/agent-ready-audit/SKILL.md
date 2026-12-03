---
name: agent-ready-audit
description: Reproducible agent-readiness and SEO audit for this blog starter. Runs local checks and curls public discovery, markdown, MCP, feed, and cache-safety endpoints.
---

# Agent-ready audit

Use this skill to verify that a deployment or local build is agent-ready and does not leak private content.

## Local checks

Run from the repo root:

```sh
bun install
bun run typecheck
bun run test
bun run lighthouse
```

Expect `typecheck` to pass with 0 errors. Investigate any Lighthouse regression before shipping.

## Live endpoint checks

Set the target origin:

```sh
SITE_URL="https://your-site.example.com"
```

### Robots and sitemap

```sh
curl -sS "$SITE_URL/robots.txt"
curl -sS "$SITE_URL/sitemap.xml"
```

Verify:

- `robots.txt` includes `Content-Signal:`, AI bot rules, `Disallow: /api/`, `Disallow: /preview/`, and `Sitemap: $SITE_URL/sitemap.xml`.
- `sitemap.xml` includes published, indexable URLs with `<lastmod>`, hreflang alternates, and `x-default`; no drafts/scheduled/deleted/noindex URLs.

### Link headers and markdown negotiation

```sh
curl -sSI -H "Accept: text/html" "$SITE_URL/en/blog/welcome-to-your-agent-ready-blog"
curl -sSI -H "Accept: text/markdown" "$SITE_URL/en/blog/welcome-to-your-agent-ready-blog"
curl -sSI "$SITE_URL/en/blog/welcome-to-your-agent-ready-blog.md"
```

Verify:

- HTML and markdown responses include `Vary: Accept`.
- `Accept: text/markdown` returns `Content-Type: text/markdown`.
- `.md` URL returns markdown.
- Link headers include `rel="api-catalog"`, `rel="describedby"` (llms), `rel="server-card"`, `rel="service-desc"`, and markdown alternate.
- Cacheable public responses have no `Set-Cookie`.

### LLM and feed surfaces

```sh
curl -sS "$SITE_URL/llms.txt"
curl -sS "$SITE_URL/llms-full.txt"
curl -sS "$SITE_URL/en/rss.xml"
curl -sS "$SITE_URL/en/atom.xml"
curl -sS "$SITE_URL/vi/rss.xml"
curl -sS "$SITE_URL/vi/atom.xml"
```

Verify they contain only public, published, indexable content.

### Well-known discovery

```sh
curl -sS "$SITE_URL/.well-known/ai-catalog.json"
curl -sS "$SITE_URL/.well-known/api-catalog"
curl -sS "$SITE_URL/.well-known/agent-skills/index.json"
curl -sS "$SITE_URL/.well-known/mcp/server-card.json"
```

Verify endpoints and URLs point at the same `SITE_URL` origin and include MCP, llms, feeds, sitemap, and API catalog links as expected.

### MCP and WebMCP

```sh
curl -sS -X POST "$SITE_URL/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

curl -sSI "$SITE_URL/webmcp.js"
```

Verify:

- `POST /mcp` returns public tools (`list_posts`, `get_post`, `search_posts`).
- Admin MCP at `/mcp/admin` rejects missing auth and accepts valid scoped keys.
- `/webmcp.js` is served and registers the same public read tools.

## Common failures and fixes

| Symptom | Likely cause | Fix |
|---|---|---|
| `SITE_URL` still `https://example.com` | `wrangler.jsonc` vars not configured | Set `SITE_URL` to the real canonical origin and redeploy |
| Markdown negotiation returns HTML | Accept handling/Vary regression | Check markdown negotiation middleware/route behavior; ensure `Vary: Accept` |
| Draft appears in sitemap/feed/llms/MCP | Visibility filter missing | Ensure content is filtered by published, not deleted, not future, and not noindex for public surfaces |
| `Set-Cookie` on public page | Session/cookie introduced on cacheable route | Remove cookie on public routes; keep public pages cache-safe |
| MCP/admin MCP auth fails unexpectedly | Missing/incorrect `PUBLISH_API_KEY` or scoped key | Verify Bearer token, key revocation, and scopes; use `/api/v1/site` to inspect key scopes |
| Discovery files point at wrong origin | `SITE_URL` mismatch | Fix `SITE_URL` and regenerate/deploy |
| `seo_warnings` block handoff | Article missing SEO/GEO fields | Fix title/description/focus keyword/internal link/alt/H1/body warnings before asking to publish |
