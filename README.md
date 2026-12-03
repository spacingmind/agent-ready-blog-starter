# Agent-ready blog starter

An MIT-licensed blog starter for Cloudflare Workers that is readable by humans, search engines and AI
agents out of the box. Astro (SSR) + D1 + R2, English and Vietnamese from day one, no admin UI: manage
content through a REST Content API, an admin MCP server, or a CLI.

> **Status: work in progress.** This is phase 1 (scaffold, schema, public pages). The Content API,
> media, agent-readiness endpoints and the one-click Deploy button land in the next phases.

## Develop locally

```sh
bun install
bun run db:migrate:local   # create the local D1 database
bun run dev
bun run test
```

See `AGENTS.md` for the project structure and rules.

## License

MIT
