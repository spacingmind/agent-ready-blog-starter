import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  adapter: cloudflare({ imageService: "passthrough" }),
  // No KV session binding: the starter does not use Astro sessions.
  session: false,
  security: { checkOrigin: false },
});
