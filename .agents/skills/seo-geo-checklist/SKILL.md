---
name: seo-geo-checklist
description: Classic SEO and GEO verification checklist for this blog starter. Matches seo-lint rules and checks sitemap, feeds, metadata, JSON-LD, markdown discovery, and Lighthouse thresholds.
---

# SEO and GEO checklist

Use this skill before asking a human to publish an article, and after major template/discovery changes.

## Article SEO lint (matches `src/lib/content/seo-lint.ts`)

Run through the API/CLI/MCP response `seo_warnings` and confirm these pass:

- [ ] **Title length:** effective title (`seo_title` or `title`) is 15-60 characters.
- [ ] **Description:** `seo_description` or `description` exists and is 120-160 characters.
- [ ] **Focus keyword in title:** if `focus_keyword` is set, it appears in the effective title.
- [ ] **Focus keyword in slug:** if set, the slugified focus keyword appears in the slug.
- [ ] **Focus keyword in first paragraph:** if set, it appears in the first non-heading, non-empty paragraph outside fenced code.
- [ ] **Focus keyword in H2:** if set, at least one `##` heading contains it.
- [ ] **Internal link:** body contains at least one internal link (`/...` or a link starting with `SITE_URL`).
- [ ] **Image alt text:** every Markdown image has non-empty alt text.
- [ ] **Single H1 rule:** no `# ` heading in the body outside fenced code; the title is the H1.
- [ ] **Body length:** body is at least 100 words.

## Classic SEO

- [ ] **Slug:** lowercase ASCII kebab-case, Vietnamese diacritics stripped, stable, <= 60 chars, not reserved (`page`, `tag`).
- [ ] **Meta title/description:** specific, accurate, and within length targets.
- [ ] **Canonical/public URL:** article resolves at `/{locale}/blog/{slug}`.
- [ ] **Hreflang/x-default:** translations share `translation_key`; sitemap and page alternates include locale links and `x-default` as appropriate.
- [ ] **Open Graph/Twitter metadata:** title, description, and OG image resolve correctly.
- [ ] **JSON-LD:** BlogPosting includes headline, datePublished, dateModified, inLanguage, author, publisher; home/blog pages include Organization/WebSite where implemented.
- [ ] **Sitemap:** `/sitemap.xml` includes published, indexable pages with `<lastmod>` and alternates; excludes drafts, scheduled, deleted, and noindex content.
- [ ] **Feeds:** `/{locale}/rss.xml` and `/{locale}/atom.xml` include published posts only.
- [ ] **Robots:** `/robots.txt` includes Content-Signal, AI bot rules, API/preview disallow, and sitemap URL.
- [ ] **IndexNow:** if configured, key file is served and publish hooks can ping search engines.

## GEO / agent readiness

- [ ] **Markdown negotiation:** article pages return `text/markdown` for `Accept: text/markdown`, include `Vary: Accept`, and support `.md` URLs.
- [ ] **llms.txt / llms-full.txt:** present, current, and exclude drafts/noindex/private content.
- [ ] **Discovery files:** `/.well-known/ai-catalog.json`, `/.well-known/api-catalog`, `/.well-known/agent-skills/index.json`, `/.well-known/mcp/server-card.json` are reachable and accurate.
- [ ] **MCP:** public `/mcp` exposes read/search tools; admin `/mcp/admin` requires auth and hides tools by scope.
- [ ] **Public cache safety:** cacheable public pages have no `Set-Cookie`.
- [ ] **No private leaks:** drafts, preview tokens, scheduled/unpublished/deleted/noindex content do not appear in public pages, sitemap, feeds, llms files, MCP, or markdown negotiation.

## Verification commands

```sh
bun run typecheck
bun run test
bun run lighthouse
```

Lighthouse CI thresholds are configured in `lighthouserc.json`; keep SEO/accessibility/best-practices scores at or above configured minimums.
