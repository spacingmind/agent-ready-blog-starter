# Content API v1

Base path: `/api/v1`. All requests except `/api/v1/openapi.json` and `/api/v1/frontmatter.schema.json`
require `Authorization: Bearer <key>`.

## Auth and scopes

Scopes: `read_drafts`, `write`, `publish`, `delete`, `admin`.

- `PUBLISH_API_KEY` (set at deploy) is a bootstrap key with all scopes; use it to mint scoped keys.
- `read_drafts` lets drafts appear in list/get responses.
- `write` creates/updates articles and uploads media.
- `publish` publishes/unpublishes.
- `delete` soft/hard deletes articles and deletes unreferenced media.
- `admin` manages API keys.

## Endpoints

### Site info
```sh
curl https://your-blog.example/api/v1/site -H "Authorization: Bearer $KEY"
```

### OpenAPI / frontmatter schema
```sh
curl https://your-blog.example/api/v1/openapi.json
curl https://your-blog.example/api/v1/frontmatter.schema.json
```

### Articles
List:
```sh
curl "https://your-blog.example/api/v1/articles?locale=en&status=published&tag=astro&limit=20" \
  -H "Authorization: Bearer $KEY"
```
Query params: `locale`, `status` (`draft`/`published`), `tag`, `q`, `cursor`, `limit` (1–100).

Create:
```sh
curl -X POST https://your-blog.example/api/v1/articles \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"locale":"en","title":"Hello","body_markdown":"# Hi","tags":["intro"]}'
```

Get / update / delete:
```sh
curl https://your-blog.example/api/v1/articles/$ID -H "Authorization: Bearer $KEY"
curl -X PUT https://your-blog.example/api/v1/articles/$ID -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{...}'
curl -X PATCH https://your-blog.example/api/v1/articles/$ID -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{"title":"New title","version":2}'
curl -X DELETE "https://your-blog.example/api/v1/articles/$ID?hard=true" -H "Authorization: Bearer $KEY"
```
`DELETE` soft-deletes by default; add `?hard=true` (requires `delete` scope) for permanent removal.

Publish / unpublish:
```sh
curl -X POST https://your-blog.example/api/v1/articles/$ID/publish \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{"published_at":"2026-01-01T00:00:00Z"}'
curl -X POST https://your-blog.example/api/v1/articles/$ID/unpublish -H "Authorization: Bearer $KEY"
```

SEO lint (non-blocking):
```sh
curl https://your-blog.example/api/v1/articles/$ID/seo -H "Authorization: Bearer $KEY"
```

Generate an abstract AI cover background (requires `write` scope). Most callers use `bun run blog cover <id>`,
which composes the final cover from it (see `docs/cli.md`):
```sh
curl -X POST https://your-blog.example/api/v1/articles/$ID/cover \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -H 'If-Match: "v3"' \
  -d '{"mode":"background","prompt":"Optional abstract background description","alt":"Descriptive alt text"}'
```

Request body (all fields optional): `prompt` (string, max 1000 chars; describes the abstract background only, the
house style is appended and the default prompt is a fixed mood phrase picked from the article's tags, never its
title or description), `alt` (string, max 500 chars; defaults to `Abstract background for <title>` in
`background` mode and `Cover illustration for <title>` in `attach` mode), `mode` (`"attach"` default or
`"background"`), `version` (integer). Send optimistic concurrency as `If-Match: "v<version>"` or `version` in the
JSON body; mismatches return `409 version_conflict`.

`mode: "background"` stores the image and returns it without changing the article (`200`, no `ETag`):
```json
{ "media": { "...": "Media object" }, "deduplicated": false, "attached": false }
```
The media is not referenced by any article, so the daily media GC removes it after the TTL unless it is used.

`mode: "attach"` (default, backward compatible) sets the raw AI image as the cover (`200`, `ETag: "v<version>"`):
```json
{
  "article": { "...": "Article object" },
  "media": { "...": "Media object" },
  "deduplicated": false,
  "seo_warnings": [],
  "attached": true
}
```
It sets `og_image_media_id` when it is empty or equal to the current cover; a custom OG image is kept.

The endpoint uses Workers AI model `@cf/black-forest-labs/flux-2-klein-4b` at `1200×624` (`$0.000287` per
512×512 output tile, ~3 tiles / ~$0.001 per image; free daily allowance 10,000 Neurons/day, then `$0.011` per
1,000 Neurons) and stores the image through the normal media pipeline. If the `AI` binding is absent (for
example, local dev), it returns `503 ai_unavailable`.

Articles without a cover image receive a non-blocking `cover_missing` SEO warning (`field: "cover_media_id"`).

### Tags
```sh
curl "https://your-blog.example/api/v1/tags?locale=en" -H "Authorization: Bearer $KEY"
```
Tags are lowercase kebab-case.

### Media
List:
```sh
curl "https://your-blog.example/api/v1/media?limit=50&offset=0" -H "Authorization: Bearer $KEY"
```

Upload (multipart):
```sh
curl -X POST https://your-blog.example/api/v1/media \
  -H "Authorization: Bearer $KEY" \
  -F "file=@./img.png" -F "alt=A description"
```

Upload from URL (SSRF-guarded):
```sh
curl -X POST https://your-blog.example/api/v1/media \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"source_url":"https://example.com/img.png","alt":"A description"}'
```
`alt` is required. Duplicate bytes are deduplicated by SHA-256 (`deduplicated: true`).

Delete (unreferenced only):
```sh
curl -X DELETE https://your-blog.example/api/v1/media/$ID -H "Authorization: Bearer $KEY"
```
Returns 409 `media_referenced` if an article still references it.

Delivery URL form: `/media/<sha256>.<ext>` (immutable).

### Keys (admin scope)
```sh
curl https://your-blog.example/api/v1/keys -H "Authorization: Bearer $KEY"
curl -X POST https://your-blog.example/api/v1/keys \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"name":"agent","scopes":["read_drafts","write"]}'
curl -X DELETE https://your-blog.example/api/v1/keys/$ID -H "Authorization: Bearer $KEY"
```
Raw key is shown once on creation; revoked keys return the record with `revoked_at`.

## Optimistic concurrency

Responses include an `ETag` header (e.g. `"v3"`). Send `If-Match: "v3"` on `PUT`/`PATCH`/`DELETE`/publish/unpublish.
On mismatch the API returns `409 version_conflict` with `current_version`.

## Vietnamese slug rules

Slugs are lowercase kebab-case. Vietnamese diacritics are transliterated. Changing a slug keeps the old one
in `slug_history`, which returns a 301. Hard-deleting an article makes its slug return 410 Gone.

## Media pipeline

- Multipart upload or `source_url` (SSRF-guarded).
- `alt` required.
- SHA-256 dedupe.
- Immutable delivery at `/media/<sha256>.<ext>`.
- 409 `media_referenced` on delete if referenced.
- 30-day cron GC removes unreferenced media (`MEDIA_GC_TTL_DAYS`).

## Connecting external clients

Any HTTP client works with `SITE_URL` + `Authorization: Bearer <key>`: the CLI, MCP agents, lazypost, or
custom scripts. See `docs/cli.md`.