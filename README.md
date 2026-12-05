# Agent-ready blog starter

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/spacingmind/agent-ready-blog-starter)

An MIT-licensed blog starter for Cloudflare Workers that is readable by humans, search engines and AI
agents out of the box. Astro (SSR) + D1 + R2, English and Vietnamese (`en`/`vi`) from day one, no admin
UI: manage content through a REST Content API, an admin MCP server, or a CLI.

## What you get

- Astro SSR on Cloudflare Workers, with D1 for articles and R2 for media.
- English and Vietnamese (`en`/`vi`) locales from day one.
- No admin UI: content is managed through Content API v1, the public/admin MCP servers, or the CLI.
- Composite covers: an abstract Workers AI background with the exact title and logo laid over it by an HTML frame (`bun run blog cover <id>`), plus HTML-frame illustrations for diagrams with exact text (`make-illustration` + `bun run blog render`).
- Full agent-readiness and classic SEO out of the box (robots, sitemap, markdown negotiation, llms.txt,
  JSON-LD, RSS/Atom, WebMCP, and more — see `docs/agent-readiness.md`).

## Quickstart

### One-click deploy

Click the button above. It provisions the Worker, a D1 database `DB`, an R2 bucket `MEDIA`, the daily media
GC cron `0 3 * * *`, and a sample article in both `en` and `vi`. You will be prompted for `PUBLISH_API_KEY`
(the bootstrap key). After deploy, set `SITE_URL` (and a custom domain) to your canonical origin.

If `SITE_URL` is left at the placeholder `https://example.com`, the Worker automatically falls back to the
request origin; set `SITE_URL` to your canonical domain once a custom domain is attached.

The Worker also declares a Workers AI `AI` binding for cover generation. No provisioned AI resource is needed
for one-click deploy; cover generation is billed to the deployer's Workers AI account (free daily allowance
10,000 Neurons/day). It uses model `@cf/black-forest-labs/flux-2-klein-4b` at `$0.000287` per 512×512 output
tile (~3 tiles / ~$0.001 per `1200×624` background). Workers AI only makes an abstract, text-free background;
`bun run blog cover <id>` composes the final 1200×630 cover locally with headless Chrome/Chromium (exact title,
first tag, site logo). For diagrams and flows, use an HTML-frame illustration (`make-illustration` skill +
`bun run blog render`); it does not use Workers AI.

### Local development

```sh
bun install
bun run db:migrate:local   # create the local D1 database
bun run dev
bun run test
```

Local dev, preview, and tests work without Cloudflare credentials (`remoteBindings` defaults to `false` in
`astro.config.mjs`, so cover generation returns `503 ai_unavailable` locally). `bun run dev` needs
`wrangler login` only for live cover generation (`CLOUDFLARE_REMOTE_BINDINGS=true bun run dev`).

### Manual deploy (wrangler CLI)

```sh
wrangler d1 migrations apply DB --remote && wrangler deploy
```

## Connecting a publishing client

Every client (the CLI, an MCP agent, lazypost, or a curl script) connects with your site URL and a Bearer
token:

```sh
SITE_URL=https://your-blog.example  # or pass --url
Authorization: Bearer <key>
```

Recommended two-key setup:

- **Agent key** with scopes `read_drafts,write` — can draft and edit, but never publish.
- **Human key** with scopes `publish,delete` — approves publication and removes content.

Create keys via `/api/v1/keys` (bootstrap key required) or `bun run blog keys create`.

## Customizing style and rules

Site style and content rules live in `content/STYLE.md` and `content/RULES.md`. The `/api/v1/site`
endpoint exposes discovery links to both (`style`, `rules`) plus the frontmatter schema and OpenAPI spec.

## Adding a locale

Locales are configured in `wrangler.jsonc` (`LOCALES`) and the `UI` dictionary in `src/lib/i18n.ts`.
See `docs/i18n.md` for the step-by-step guide.

## Documentation

- [Quickstart](docs/quickstart.md)
- [Content API](docs/content-api.md)
- [CLI](docs/cli.md)
- [i18n](docs/i18n.md)
- [Agent readiness](docs/agent-readiness.md)

## License

MIT