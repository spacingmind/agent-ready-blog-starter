# Blog editorial and safety rules

These rules apply to every article draft, edit, and publication in this repository. They are guardrails,
not style suggestions. When a rule conflicts with speed, follow the rule.

## Truth and sourcing

- **No invented facts, quotes, statistics, or sources.** Only include information you can verify from the
  codebase, user-provided material, or a cited source. If you cannot verify it, leave it out or mark it as
  a question for a human reviewer.
- **Be careful with numbers and dates.** Check versions, command names, file paths, and configuration
  values against the repository before publishing.
- **Attribute claims that need attribution.** Link to primary sources when citing external behavior,
  standards, or documentation.

## Drafts and publishing

- **Drafts always go through human review.** Agents may create and edit drafts; humans publish. Do not
  publish an article unless a human explicitly asked for publication and the content is ready.
- **Never write to D1 directly.** All content changes go through the Content API, admin MCP server, or CLI,
  which go through the content service. Direct SQL against `articles` bypasses validation, hooks, and
  safety checks.
- **Inspect warnings before asking to publish.** Fix `seo_warnings` returned by create/update/publish flows
  before handing a draft off for publication, unless a human explicitly accepts a specific warning.

## Content quality

- **Alt text is required on every image.** Every Markdown image must have meaningful alt text. Decorative
  images should be rare in technical articles; if used, explain why.
- **Every article should have a cover image before publishing.** Recommended size is 1200×630, with descriptive
  alt text. A missing cover image produces a non-blocking `cover_missing` warning. Make one with
  `bun run blog cover <id>`: an abstract, text-free AI background with the exact title and the site logo laid
  over it as an HTML frame. Or render your own HTML frame with `bun run blog render --cover <id> --alt "..."`,
  or upload one with `cover:` frontmatter or `bun run blog media upload`. Never put AI-generated text or
  logos in an image: the AI model only makes backgrounds, and the prompt never contains the title.
- **HTML-frame illustrations must be self-contained and safe.** When using an HTML frame (for a diagram, flow,
  comparison, or a cover that needs exact text), the file must contain no external network requests (no CDN
  stylesheets, web fonts, remote images, or external scripts — inline CSS/SVG and system/local fonts only).
  Text must be readable at small sizes (generous font sizes, high contrast, concise labels, plenty of
  whitespace). Descriptive alt text is always required. Do not include third-party logos without permission.
- **Single H1 rule.** The article title is the H1. The body starts at H2 (`##`). Do not add `#` headings
  inside the body.
- **Use clear, stable slugs.** Slugs are lowercase ASCII kebab-case. Strip Vietnamese diacritics. Keep them
  short, descriptive, and stable; changing a published slug creates redirect/history obligations.
- **Keep drafts private.** Drafts, preview tokens, and unpublished content must never appear on public
  surfaces: pages, sitemap, feeds, llms.txt, MCP, markdown negotiation, or catalogs.

## Links and media

- **Link hygiene.** Check that links resolve to the intended destination. Use internal links for related
  site content. For external links, use appropriate `rel` values when rendering or authoring HTML:
  `rel="noopener"` for new-tab external links, and `nofollow`, `sponsored`, or `ugc` when the link
  relationship requires it.
- **Prefer durable sources.** Link to canonical documentation or primary sources, not ephemeral search
  results.
- **Use owned or permitted media.** Do not upload images you do not have rights to use. Provide alt text
  and keep media relevant to the content.

## Review checklist before handoff

- Facts, commands, paths, and API examples verified against the repo or primary sources.
- English/Vietnamese content is natural and aligned by `translation_key`.
- Title, slug, description, tags, focus keyword, and cover image (with descriptive alt text) are present and sensible.
- Body starts at H2; images have alt text; links are checked.
- `seo_warnings` reviewed and fixed where possible.
- Draft saved through API/MCP/CLI; preview URL shared for human review.
