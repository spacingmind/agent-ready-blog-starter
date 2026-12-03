---
name: blog-setup
description: First-run setup checklist for the agent-ready blog starter. Configure site vars, secrets, migrations, scoped API keys, and verify discovery endpoints.
---

# Blog setup

Use this skill when setting up a fresh clone of this repository for local development or a first deployment.

## Checklist

### 1. Configure site variables

Edit `wrangler.jsonc` `vars`:

- `SITE_NAME`: the public site name.
- `SITE_URL`: the canonical origin, no trailing slash. Replace the default `https://example.com`.
- `LOCALES`: comma-separated locales supported by the site, for example `en,vi`.
- `DEFAULT_LOCALE`: must be one of `LOCALES`, usually `en`.

Keep `SITE_URL` accurate; it is used for canonical URLs, sitemap, feeds, discovery files, and MCP metadata.

### 2. Install and migrate locally

```sh
bun install
bun run db:migrate:local
bun run dev
```

`bun run dev` runs `wrangler types && astro dev` with local D1/R2 bindings from the Cloudflare Vite plugin.

For production, the human/operator deploys with `bun run deploy` (applies remote D1 migrations and deploys). Do not run deploy, `wrangler login`, `wrangler deploy`, or remote D1 commands from an agent session unless the human explicitly asked for that exact action.

### 3. Set the bootstrap publish secret

Set a strong `PUBLISH_API_KEY` secret. The bootstrap key has all scopes and is intended for initial setup; create scoped keys after it works.

```sh
wrangler secret put PUBLISH_API_KEY
```

For local development, you can also use `.dev.vars` (never commit it):

```sh
PUBLISH_API_KEY="replace-with-a-long-random-secret"
```

### 4. Create scoped API keys

Use the bootstrap key to create least-privilege keys through the Content API. The raw key is returned only once.

**Agent key (draft/read, no publish):**

```sh
curl -X POST "$SITE_URL/api/v1/keys" \
  -H "Authorization: Bearer $PUBLISH_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"agent-writer","scopes":["read_drafts","write"]}'
```

**Human publish key:**

```sh
curl -X POST "$SITE_URL/api/v1/keys" \
  -H "Authorization: Bearer $PUBLISH_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"human-publisher","scopes":["read_drafts","write","publish","delete"]}'
```

You can also use the CLI:

```sh
bun run blog --url "$SITE_URL" --key "$PUBLISH_API_KEY" keys create --name agent-writer --scopes read_drafts,write
bun run blog --url "$SITE_URL" --key "$PUBLISH_API_KEY" keys create --name human-publisher --scopes read_drafts,write,publish,delete
```

Available scopes: `read_drafts`, `write`, `publish`, `delete`, `admin`. Give agents only the scopes they need; agents should not receive `publish` unless a human explicitly intends that.

### 5. Verify the site API

Check the authenticated site endpoint:

```sh
curl -s "$SITE_URL/api/v1/site" -H "Authorization: Bearer $PUBLISH_API_KEY"
```

Confirm it returns the expected `name`, `url`, `locales`, `default_locale`, and `scopes`.

### 6. Run the agent-ready audit

Use the `agent-ready-audit` skill to verify discovery endpoints, markdown negotiation, MCP, feeds, sitemap, and public-cache safety before considering setup complete.
