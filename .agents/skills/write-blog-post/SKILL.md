---
name: write-blog-post
description: Authoring workflow for creating or updating blog posts in this repo. Covers style/rules, SEO/GEO fields, bilingual drafts, CLI/MCP drafting, seo_warnings, and human review before publish.
---

# Write a blog post

Use this skill when drafting a new article or revising an existing draft.

## Before writing

1. **Read the rules and style guide.**
   - `content/STYLE.md` for voice, structure, and translation guidance.
   - `content/RULES.md` for editorial and safety guardrails.
2. **Confirm the facts.** Do not invent facts, quotes, statistics, or sources. Verify commands, file paths, and behavior against the repository or primary sources.
3. **Pick a focus keyword.** Choose the phrase a reader would search for. Use it naturally; do not stuff it.

## Plan the article

- **Title:** clear and specific, <= 60 characters. The title is the page H1.
- **Slug:** lowercase ASCII kebab-case. Strip Vietnamese diacritics (`đ` -> `d`). Keep it short and stable. Example: `tieng-viet-co-dau`.
- **Description:** 120-160 characters. Summarize the value of the article plainly.
- **Tags:** a small set of relevant tags.
- **Translation:** write both `en` and `vi` versions sharing one `translation_key`. Translations must be natural, not literal machine translations.

## GEO/SEO structure

- **Answer first.** The opening paragraph should answer the main question immediately and include the focus keyword naturally.
- **Question-style H2s.** Use helpful question headings where they fit, and include the focus keyword in at least one H2 when natural.
- **Body starts at H2.** Never add `#` headings in the body.
- **Internal links.** Link to relevant pages on the same site, such as `/en/blog` or related articles.
- **External links.** Link to primary sources when needed. Use appropriate `rel` values when authoring HTML (`noopener`, and `nofollow`/`sponsored`/`ugc` when required).
- **Images.** Every image needs descriptive alt text. If uploading local images through the CLI, alt text is required.
- **Cover image.** Every article should have a cover image (recommended 1200×630) with descriptive alt text. Choose the right kind:
  - **Standard cover** (`bun run blog cover <id>`): an abstract, text-free AI background with the exact title and site logo in an HTML frame. `--no-ai` uses a gradient, `--dry-run` previews the PNG without uploading. The AI model only makes the background and its prompt never contains the title, so never ask it for text or logos.
  - **HTML frame** (`make-illustration` skill + `bun run blog render --cover <id> --alt "..."`): diagrams, flows, comparisons, or covers with custom layout and exact text.
  - You can also upload a ready-made image with `cover:` frontmatter or `bun run blog media upload`.
- **In-article illustrations.** For diagrams, flows, step lists, comparisons, or architecture schematics in the body, prefer an HTML frame rendered with `bun run blog render` (see the `make-illustration` skill). Never use AI-generated images for text or labels.
- **Concrete examples.** Prefer runnable commands and real code blocks.

## Draft with CLI or admin MCP

All content changes go through the content service via CLI, REST API, or admin MCP. Never write to D1 directly.

### CLI

Create a Markdown file with frontmatter, then create a draft:

```sh
bun run blog --url "$SITE_URL" --key "$BLOG_API_KEY" create ./draft.en.md
```

Update an existing draft:

```sh
bun run blog --url "$SITE_URL" --key "$BLOG_API_KEY" update <article-id> ./draft.en.md
```

The CLI can upload local cover/OG/body images referenced from frontmatter or Markdown and rewrite them to media URLs.

### Admin MCP

Connect to `/mcp/admin` with a Bearer key that has the needed scopes. Useful tools:

- `create_article` - create a draft/article.
- `update_article` - patch content; supports `images` placeholders with `source_url` and `alt`.
- `upload_media` - upload by `source_url` or base64 (alt required).
- `list_articles` / `get_article` - inspect drafts when `read_drafts` scope is present.

## Check SEO warnings

Create/update/publish responses include `seo_warnings`. Inspect and fix them before asking a human to publish. Common fixes:

- `title_too_short` / `title_too_long`: adjust `seo_title` or `title`.
- `description_missing` / `description_too_short` / `description_too_long`: write a clear 120-160 char description.
- `focus_keyword_missing_*`: include the focus keyword naturally in title, slug, first paragraph, or an H2.
- `no_internal_link`: add a relevant internal link.
- `image_missing_alt`: add descriptive alt text.
- `h1_in_body`: change body `#` headings to `##` or lower.
- `body_too_short`: expand with useful, verified content.
- `cover_missing`: add a cover image by composing one (`bun run blog cover <id>`) or uploading one (`cover:` frontmatter or `bun run blog media upload`).

You can also check via REST:

```sh
curl -s "$SITE_URL/api/v1/articles/<id>/seo" -H "Authorization: Bearer $BLOG_API_KEY"
```

## Human review before publish

- Agents draft; humans publish.
- Share the draft `preview_url` returned by the API/MCP/CLI response with the human reviewer.
- Do not call publish endpoints/tools unless a human explicitly asked you to publish.
- Before handoff, confirm the English and Vietnamese drafts share the same `translation_key`, have no unresolved SEO warnings you can fix, and contain only verified information.
