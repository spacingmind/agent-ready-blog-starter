# CLI

Run with `bun run blog <cmd>`. Configure via environment variables `BLOG_URL` and `BLOG_API_KEY`, or flags
`--url` / `--key`. Add `--json` for machine-readable output where supported.

## Commands

- `list` — list articles. Flags: `--locale`, `--status`, `--tag`, `--q`, `--limit`, `--cursor`.
- `get <id>` — fetch one article.
- `create <file.md>` — create from a Markdown file (with frontmatter). Optional `--id` for upsert via PUT.
- `update <id> <file.md>` — PATCH an article. Optional `--if-match <etag>`.
- `cover <id>` — compose and attach a cover image (see [Compose a cover](#compose-a-cover)). Flags: `--no-ai`, `--dry-run`, `--prompt "..."`, `--alt "..."`, `--template <frame.html>`, `--out <file.png>`, `--if-match <version>`, `--chrome <path>`, `--legacy-ai`.
- `render <frame.html>` — render a self-contained HTML/CSS frame to a PNG with local headless Chrome/Chromium. Flags: `--size <WxH>`, `--out <file.png>`, `--upload`, `--cover <article-id>`, `--alt "..."`, `--if-match <version>`, `--chrome <path>`.
- `publish <id>` — publish. Optional `--at <iso>` to schedule, `--if-match`.
- `unpublish <id>` — revert to draft. Optional `--if-match`.
- `delete <id>` — soft delete. Add `--hard` for permanent. Optional `--if-match`.
- `media list` — list media.
- `media upload <file|url> --alt "..."` — upload a file or fetch from URL.
- `media delete <id>` — delete unreferenced media.
- `keys list` / `keys create --name X --scopes a,b` / `keys revoke <id>`.

## Compose a cover

```sh
bun run blog cover <id> [--no-ai] [--prompt "abstract background"] [--alt "..."] [--template frame.html] [--out file.png] [--dry-run] [--if-match <version>] [--chrome <path>] [--legacy-ai]
```

Covers are composed locally so the title is always exact. Workers AI only makes an abstract, text-free
background; the title, first tag, and site logo are laid over it as an HTML frame and rendered to 1200×630.

1. `GET` the article (title, tags, version, current cover and OG image).
2. `POST /api/v1/articles/{id}/cover` with `{"mode":"background"}`. The server builds the prompt from a fixed style
   (palette follows your theme preset) plus a mood phrase picked from the tags. The prompt never contains the title,
   description, or raw tags, and avoids words like "text" or "logo" because small FLUX models paint garbled glyphs
   when they see them. The image is stored but the article is not changed (`attached: false`). Skipped with `--no-ai`;
   a `503 ai_unavailable` falls back to the gradient with a warning; other errors fail the command.
3. Download the background, fill `scripts/cover-frame.ts` (or your `--template`), and render it with headless Chrome.
4. Upload the PNG and `PATCH` `cover_media_id` with `If-Match` set to the fetched version (an explicit `--if-match`
   wins). `og_image_media_id` is set too when it is empty or equal to the current cover, so regenerating a cover also
   replaces an OG image that was only a copy of it; a custom OG image is kept.

The frame reads `src/site.config.ts`: site name, `logo` (a `/public` path or an http(s) URL; without one it draws a
monogram mark from the site name), `theme`, `accentColor`, and `fonts.sans`. `THEME`, `SITE_NAME`, and `ACCENT_COLOR`
in the CLI environment override them like they do in the Worker. Frames are fully inlined (data URIs, no network).

Flags:

- `--no-ai` — skip Workers AI and use a CSS-gradient background.
- `--dry-run` — render only; do not upload or patch (the AI background is still generated unless `--no-ai`).
- `--prompt "..."` — describe the abstract background only; never the title or text. The house style is appended.
- `--template <frame.html>` — your own frame with `{{title}}`, `{{eyebrow}}`, `{{site}}`, `{{locale}}` (HTML-escaped)
  and `{{logo}}`, `{{background}}` (data URIs, empty when unavailable).
- `--out <file.png>` — output path. Defaults to `blog-cover-<slug>-<locale>.png` under the OS temp directory.
- `--alt "..."` — alt text of the uploaded cover. Defaults to `Cover image for "<title>"`.
- `--legacy-ai` — the old one-shot flow: attach the raw AI image as the cover (decorative only).

Output: `{ "out", "background", "media", "article", "seo_warnings" }` (`seo_warnings` also go to stderr), or
`{ "out", "background", "dry_run": true }` with `--dry-run`. Unused background media is removed by the daily media GC.

## Render HTML-frame illustrations

`render` turns a self-contained HTML/CSS frame into a PNG using a locally installed Chrome/Chromium in headless mode (no extra npm browser dependency; server-side rendering is out of scope).

```sh
bun run blog render <frame.html> [--size 1600x900] [--out file.png] [--upload] [--cover <article-id>] [--alt "..."] [--if-match <version>] [--chrome <path>]
```

Flags:

- `--size <WxH>` — output size in pixels. Defaults to `1200x630` when `--cover` is passed, otherwise `1600x900`.
- `--out <file.png>` — output path. Defaults to `<frame-stem>.png` (e.g. `cover.html` → `cover.png`).
- `--upload` — upload the rendered PNG via `POST /api/v1/media`. Requires `--alt`.
- `--cover <article-id>` — upload the rendered PNG and patch the article (`cover_media_id`, and `og_image_media_id` when it is empty or equal to the current cover). Requires `--alt`.
- `--alt "..."` — descriptive alt text (required with `--upload` or `--cover`).
- `--if-match <version>` — optimistic concurrency when used with `--cover`. If omitted, the CLI sends the article `version` from `GET /api/v1/articles/:id` as `If-Match`, so a concurrent edit returns 409 instead of being overwritten. An explicit `--if-match` wins.
- `--chrome <path>` — path to a Chrome/Chromium executable.

Browser detection: the CLI looks for a local Chrome/Chromium at standard macOS/Linux paths, or uses `CHROME_PATH` / `--chrome`. If no browser is found it exits with a clear error. Rendering uses an isolated temporary `--user-data-dir`.

Output (JSON):

- Without `--upload` / `--cover`: `{ "out", "width", "height" }`.
- With `--upload --alt "..."`: `{ "out", "width", "height", "media" }` (includes `media.url`).
- With `--cover <article-id> --alt "..."`: `{ "out", "width", "height", "media", "article", "seo_warnings" }` and writes `seo_warnings` to stderr when present.

CI note: live rendering is skipped when no browser is installed (the command requires a local Chrome/Chromium; CI environments without one should skip render tests/steps).

See the `make-illustration` skill (`.agents/skills/make-illustration/SKILL.md`) for frame authoring rules (self-contained HTML, no external requests, readable text, descriptive alt).

## Markdown frontmatter

Fields (see `/api/v1/frontmatter.schema.json`): `title`, `locale` (required), `slug`, `translation_key`,
`description`, `tags`, `author`, `cover`, `cover_alt`, `og_image`, `og_image_alt`, `seo_title`,
`seo_description`, `focus_keyword`, `noindex`.

## Automatic local image upload

On `create`/`update`, local image paths are uploaded and rewritten:

- `cover` / `og_image` frontmatter fields → uploaded, replaced by `cover_media_id` / `og_image_media_id`.
- Inline `![alt](./img.png)` → uploaded, URL rewritten to the media delivery URL.

`alt` text is required for inline images. Uploads are deduplicated by SHA-256.