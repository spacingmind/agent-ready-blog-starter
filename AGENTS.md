# AGENTS.md

Guidance for AI coding agents (and humans) working in this repository. It is also read by agents that
write content for a deployed blog; the content rules live in `content/STYLE.md` and `content/RULES.md`.

## What this is

An agent-ready blog starter: Astro (SSR) on Cloudflare Workers, D1 for articles, R2 for media, English and
Vietnamese from day one. There is no admin UI: content is managed through the Content API (REST), the admin
MCP server, or the CLI. All of them go through one internal content service (`src/lib/content/service.ts`).

## Commands

```sh
bun install
bun run dev            # wrangler types + astro dev (local D1/R2 via the Cloudflare Vite plugin)
bun run typecheck      # wrangler types + astro check (must have 0 errors)
bun run test           # vitest (Workers runtime, local D1)
bun run build          # astro build
bun run db:migrate:local
```

`bun run deploy` applies D1 migrations to the remote database and deploys. **Never run it, or any
`wrangler login`, `wrangler deploy` or `wrangler d1 ... --remote`, from an agent session** unless the
human asked for exactly that.

## Structure

| Path | Purpose |
|---|---|
| `src/pages/` | Public routes (`/{locale}/blog`, `/{locale}/blog/{slug}`, tags, preview) |
| `src/layouts/`, `src/components/`, `src/styles/` | Server-rendered UI, zero client JS |
| `src/lib/content/` | The content service: the only code that reads or writes articles |
| `src/lib/markdown.ts` | Markdown to sanitized HTML (no raw HTML) |
| `src/lib/i18n.ts`, `src/lib/slug.ts` | Locale handling, UI strings, slug rules |
| `migrations/` | D1 migrations (`0002_seed_sample_article.sql` is generated from `content/seed/`) |
| `content/` | Editable site style and rules, seed article sources |
| `test/` | Vitest tests |

## Rules

- **Never commit secrets**: no `.dev.vars`, API keys, tokens or databases. Use example values.
- **Everything goes through the content service.** Do not write SQL against `articles` from pages or
  endpoints, and never write to D1 directly to publish content.
- **Drafts always go through review.** Agents may create and edit drafts; a human publishes. Drafts must
  never appear on any public surface (pages, sitemap, feeds, llms.txt, MCP, markdown negotiation).
- **No invented facts, quotes, statistics or sources** in content you write.
- Keep dependencies few and well known; justify each new one in the PR.
- TypeScript strict; English for code, comments and docs.
- Public/legacy URLs stay stable: changing a slug must keep the old one in `slug_history` (301).
- Add or update tests with every behavior change; do not weaken a test to make it pass.
