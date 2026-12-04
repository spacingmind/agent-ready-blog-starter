import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  adapter: cloudflare({
    imageService: "passthrough",
    // Disable remote bindings (such as Workers AI) by default in local dev/preview/CI
    // so they run without Cloudflare credentials. Set CLOUDFLARE_REMOTE_BINDINGS=true
    // after `wrangler login` to use live Workers AI in `bun run dev`.
    remoteBindings: process.env.CLOUDFLARE_REMOTE_BINDINGS === "true",
  }),
  // No KV session binding: the starter does not use Astro sessions.
  session: false,
  security: { checkOrigin: false },
});
