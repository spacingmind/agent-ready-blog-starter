# Quickstart

## One-click deploy to Cloudflare

Click the Deploy to Cloudflare button in the README. It provisions:

- the Worker (Astro SSR),
- a D1 database named `DB`,
- an R2 bucket named `MEDIA`,
- the daily media GC cron `0 3 * * *`,
- a sample article in both `en` and `vi`.

During deploy you are prompted for `PUBLISH_API_KEY` (the bootstrap key with all scopes). Save it — it is
shown only at deploy time and is your initial way in.

The Worker also declares a Workers AI `AI` binding for cover generation. No provisioned AI resource is needed
for one-click deploy; cover generation is billed to the deployer's Workers AI account (free daily allowance
10,000 Neurons/day). It uses model `@cf/black-forest-labs/flux-2-klein-4b` at `$0.000287` per 512×512 output
tile (~3 tiles / ~$0.001 per `1200×624` background). It only makes an abstract, text-free background; `bun run blog cover <id>` lays the exact title and logo over it locally and uploads a 1200×630 PNG.

## Setting SITE_URL and a custom domain

`wrangler.jsonc` ships with `SITE_URL = "https://example.com"`. After attaching a custom domain, set
`SITE_URL` to your canonical origin (no trailing slash). If `SITE_URL` is left at the placeholder
`https://example.com`, the Worker automatically falls back to the request origin; set `SITE_URL` to your
canonical domain once a custom domain is attached so canonical URLs, feeds and sitemaps are stable.

## Creating scoped keys

Use the bootstrap key (`PUBLISH_API_KEY`) to mint scoped keys:

```sh
# agent key: drafts only
bun run blog keys create --name "agent" --scopes "read_drafts,write" --url https://your-blog.example --key <bootstrap>

# human key: publish + delete
bun run blog keys create --name "human" --scopes "publish,delete" --url https://your-blog.example --key <bootstrap>
```

Or via the API:

```sh
curl -X POST https://your-blog.example/api/v1/keys \
  -H "Authorization: Bearer <bootstrap>" \
  -H "Content-Type: application/json" \
  -d '{"name":"agent","scopes":["read_drafts","write"]}'
```

The raw key is returned once on creation.

## Local development and testing

```sh
bun install
bun run db:migrate:local   # create the local D1 database
bun run dev                # wrangler types + astro dev
bun run typecheck          # wrangler types + astro check
bun run test               # vitest (Workers runtime, local D1)
bun run build              # astro build
```

Local dev, preview, tests, and CI work without Cloudflare credentials because remote bindings are disabled by
default in `astro.config.mjs` (the cover generation endpoint returns `503 ai_unavailable` locally). `bun run dev`
needs `wrangler login` only for live cover generation — run `CLOUDFLARE_REMOTE_BINDINGS=true bun run dev` after
logging in.

## Manual deploy (wrangler CLI)

```sh
wrangler d1 migrations apply DB --remote && wrangler deploy
```

## Optional environment variables

All optional; intentionally not in `.dev.vars.example`:

- `INDEXNOW_KEY` — enables IndexNow key file + ping on publish.
- `GOOGLE_SITE_VERIFICATION` — emits a verification meta tag.
- `BING_SITE_VERIFICATION` — emits a Bing verification meta tag.
- `AI_BOTS_POLICY` — `allow` (default) or `disallow` for AI crawlers in robots.txt.
- `CONTENT_SIGNAL` — `Content-Signal` directive (default `search=yes, ai-train=yes, ai-input=yes`).
- `MEDIA_GC_TTL_DAYS` — unreferenced media retention before GC (default 30).
- `API_RATE_LIMIT_PER_MIN` — per-key write rate limit.