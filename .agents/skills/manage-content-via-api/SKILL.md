---
name: manage-content-via-api
description: CRUD guide for managing blog content through the CLI, admin MCP, and REST Content API. Covers auth, scopes, ETag concurrency, media uploads, and the rule that agents draft while humans publish.
---

# Manage content via API

Use this skill when creating, reading, updating, deleting, or publishing content through supported interfaces.

## Ground rules

- **Everything goes through the content service.** Use the CLI, admin MCP server, or REST Content API. Never write to D1 directly.
- **Agents draft; humans publish.** Agents may create and edit drafts. Do not publish unless a human explicitly asked for it.
- **Drafts stay private.** Do not expose drafts on public surfaces.
- **Fix `seo_warnings` before asking to publish.**

## Authentication and scopes

All management endpoints require `Authorization: Bearer <key>`.

Scopes:

- `read_drafts`: read drafts/private article state.
- `write`: create/update articles and upload media.
- `publish`: publish/unpublish.
- `delete`: delete articles/media as allowed.
- `admin`: manage API keys.

Bootstrap `PUBLISH_API_KEY` has all scopes. Prefer scoped keys for normal work.

## CLI (`bun run blog ...`)

The CLI calls the REST API. Configure with flags or env vars:

```sh
export BLOG_URL="https://your-site.example.com"
export BLOG_API_KEY="blog_..."
# or pass --url and --key
```

### Articles

```sh
bun run blog list --locale en --status draft
bun run blog get <article-id>
bun run blog create ./draft.en.md
bun run blog create ./draft.en.md --id <article-id>   # PUT/upsert by id
bun run blog update <article-id> ./draft.en.md
bun run blog cover <article-id> [--no-ai] [--prompt "abstract background"] [--alt "..."] [--template frame.html] [--out file.png] [--dry-run] [--if-match <version>] [--chrome <path>]
bun run blog publish <article-id>
bun run blog publish <article-id> --at 2026-12-10T09:00:00.000Z
bun run blog unpublish <article-id>
bun run blog delete <article-id>
bun run blog delete <article-id> --hard
```

Notes:

- `create`/`update` read Markdown frontmatter + body. Local image paths in frontmatter/body can be uploaded and rewritten.
- `update`, `cover`, `publish`, `unpublish`, and `delete` accept `--if-match <etag-or-version>` for optimistic concurrency.
- CLI prints JSON responses; create/update/cover print `seo_warnings` to stderr when present.
- `cover` composes the cover locally: an abstract, text-free Workers AI background plus an HTML frame with the exact title, first tag, and site logo (or monogram mark), rendered to 1200×630 with headless Chrome. It uploads the PNG and sets `cover_media_id` with the fetched version as `If-Match`; `og_image_media_id` is set when it is empty or equal to the current cover (a custom OG image is kept). It prints `{ out, background, media, article, seo_warnings }`. `--no-ai` uses a gradient background (a 503 `ai_unavailable` falls back to it with a warning), `--dry-run` only renders, `--prompt` describes the abstract background only (never the title or text), `--template` fills your own frame. `--legacy-ai` attaches the raw AI image (decorative only).

### Render illustrations (HTML frames)

Render a self-contained HTML/CSS frame to a PNG with a locally installed headless Chrome/Chromium (no extra npm browser dependency; server-side rendering is out of scope). See the `make-illustration` skill for frame authoring rules.

```sh
bun run blog render <frame.html> [--size 1600x900] [--out file.png] [--upload] [--cover <article-id>] [--alt "..."] [--if-match <version>] [--chrome <path>]
```

- `--size <WxH>`: output size. Defaults to `1200x630` when `--cover` is passed, otherwise `1600x900`.
- `--out <file.png>`: output path. Defaults to `<frame-stem>.png`.
- `--upload`: upload the rendered PNG to media (`POST /api/v1/media`). Requires `--alt`.
- `--cover <article-id>`: upload the rendered PNG and patch the article (`cover_media_id`, and `og_image_media_id` when it is empty or equal to the current cover). Requires `--alt`. Accepts `--if-match <version>` for optimistic concurrency. If `--if-match` is omitted, the CLI sends the fetched article `version` as `If-Match`. An explicit `--if-match` wins.
- `--alt "..."`: descriptive alt text (required with `--upload` or `--cover`).
- `--chrome <path>`: Chrome/Chromium executable (or set `CHROME_PATH`).

Output: without `--upload`/`--cover` prints `{ out, width, height }`. With `--upload` prints `{ out, width, height, media }`. With `--cover` prints `{ out, width, height, media, article, seo_warnings }` and writes `seo_warnings` to stderr when present.

### Media

```sh
bun run blog media list
bun run blog media upload ./image.png --alt "Descriptive alt text"
bun run blog media upload https://example.com/image.png --alt "Descriptive alt text"
bun run blog media delete <media-id>
```

### Keys

```sh
bun run blog keys list
bun run blog keys create --name agent-writer --scopes read_drafts,write
bun run blog keys revoke <key-id>
```

## Admin MCP (`/mcp/admin`)

Connect with a Bearer API key. Tools are exposed based on scopes.

Common tools:

- `list_articles`, `get_article` - read articles; drafts require `read_drafts`.
- `create_article`, `update_article` - require `write`.
- `publish_article`, `unpublish_article` - require `publish`.
- `delete_article` - requires `delete`; `hard=true` performs hard delete.
- `upload_media` - requires `write`; accepts `alt` and either `source_url` or `base64` (<= 2 MiB).
- `generate_cover` - requires `write`; args `{ id, prompt?, alt?, mode?, version? }`. Generates an abstract, text-free AI image, mirroring `POST /api/v1/articles/:id/cover`. `mode: "background"` only stores it and returns `{ media, deduplicated, attached: false }`; compose the final cover with `bun run blog cover <id>`. `mode: "attach"` (default) sets the raw image as the cover.

Image placeholder flow: include `images` in `create_article`/`update_article` with `placeholder`, `source_url`, and `alt`. The server uploads media and replaces placeholders in the markdown body.

## REST API (`/api/v1/*`)

### Site

- `GET /api/v1/site` - returns site config, key scopes, and useful links.

### Articles

- `GET /api/v1/articles` - list; supports `locale`, `status`, `tag`, `q`, `cursor`, `limit`. `status=draft` requires `read_drafts`.
- `POST /api/v1/articles` - create (`write`; `publish` if creating published).
- `GET /api/v1/articles/:id` - fetch by id. Draft/private requires `read_drafts`.
- `PUT /api/v1/articles/:id` - upsert/create-or-replace by id (`write`; `publish` for published transitions).
- `PATCH /api/v1/articles/:id` - partial update (`write`).
- `POST /api/v1/articles/:id/publish` - publish (`publish`). Optional `published_at`.
- `POST /api/v1/articles/:id/unpublish` - unpublish to draft (`publish`).
- `DELETE /api/v1/articles/:id?hard=true` - delete (`delete`).
- `GET /api/v1/articles/:id/seo` - SEO lint/warnings.
- `POST /api/v1/articles/:id/cover` - generate an abstract, text-free AI image (`write`). Optional JSON body `{ prompt?, alt?, mode?, version? }`. `mode: "background"` returns `{ media, deduplicated, attached: false }` without changing the article. Default `mode: "attach"` sets the cover (optional `If-Match` or body `version`) and returns `{ article, media, deduplicated, seo_warnings, attached: true }` with `ETag`.

### Media

- `GET /api/v1/media` - list media.
- `POST /api/v1/media` - upload. Multipart form: `file`, `alt`. JSON: `source_url`, `alt`. Requires `write`.
- `DELETE /api/v1/media/:id` - delete media.

### Keys

- `GET /api/v1/keys` - list keys (`admin`).
- `POST /api/v1/keys` - create key (`admin`), returns raw `key` once.
- `DELETE /api/v1/keys/:id` - revoke key (`admin`).

## Concurrency with ETag / If-Match

Article responses include `ETag: "<version>"`. For mutating requests, send the expected version either as:

- `If-Match: "<version>"` header, or
- `version` in the JSON body (where supported).

If the version does not match, the API returns a conflict. Always re-read the latest article before retrying a conflicted update.

## External clients

External clients (for example, lazypost or custom scripts) should use the same REST API and scoped keys. They must follow the same rules: no direct D1 writes, no publishing without explicit human intent, and preserve drafts/private content boundaries.
