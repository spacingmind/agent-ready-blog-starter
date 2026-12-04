# CLI

Run with `bun run blog <cmd>`. Configure via environment variables `BLOG_URL` and `BLOG_API_KEY`, or flags
`--url` / `--key`. Add `--json` for machine-readable output where supported.

## Commands

- `list` — list articles. Flags: `--locale`, `--status`, `--tag`, `--q`, `--limit`, `--cursor`.
- `get <id>` — fetch one article.
- `create <file.md>` — create from a Markdown file (with frontmatter). Optional `--id` for upsert via PUT.
- `update <id> <file.md>` — PATCH an article. Optional `--if-match <etag>`.
- `cover <id>` — generate and attach an AI cover image. Optional `--prompt "..."`, `--alt "..."`, `--if-match <version>`. Prints the JSON response (including `media.url` and `seo_warnings`) and prints `seo_warnings` to stderr when present.
- `publish <id>` — publish. Optional `--at <iso>` to schedule, `--if-match`.
- `unpublish <id>` — revert to draft. Optional `--if-match`.
- `delete <id>` — soft delete. Add `--hard` for permanent. Optional `--if-match`.
- `media list` — list media.
- `media upload <file|url> --alt "..."` — upload a file or fetch from URL.
- `media delete <id>` — delete unreferenced media.
- `keys list` / `keys create --name X --scopes a,b` / `keys revoke <id>`.

## Markdown frontmatter

Fields (see `/api/v1/frontmatter.schema.json`): `title`, `locale` (required), `slug`, `translation_key`,
`description`, `tags`, `author`, `cover`, `cover_alt`, `og_image`, `og_image_alt`, `seo_title`,
`seo_description`, `focus_keyword`, `noindex`.

## Automatic local image upload

On `create`/`update`, local image paths are uploaded and rewritten:

- `cover` / `og_image` frontmatter fields → uploaded, replaced by `cover_media_id` / `og_image_media_id`.
- Inline `![alt](./img.png)` → uploaded, URL rewritten to the media delivery URL.

`alt` text is required for inline images. Uploads are deduplicated by SHA-256.