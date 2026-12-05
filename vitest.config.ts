import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig, defineProject } from "vitest/config";

const migrations = () => readD1Migrations(path.join(import.meta.dirname, "migrations"));

export default defineConfig({
  test: {
    projects: [
      defineProject({
        plugins: [
          cloudflareTest(async () => ({
            main: "./test/worker-stub.ts",
            remoteBindings: false,
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await migrations(),
                PUBLISH_API_KEY: "test-bootstrap-key",
              },
            },
          })),
        ],
        test: {
          name: "unit",
          // Lets test/cover-frame.test.ts read the theme CSS (`?raw`) to check the cover frame tokens.
          css: { include: [/src\/styles\/themes\/.*\.css/] },
          include: ["test/**/*.test.ts"],
          exclude: ["test/pages*.test.ts", "test/api*.test.ts", "test/agent*.test.ts", "test/layout*.test.ts"],
        },
      }),
      defineProject({
        plugins: [
          cloudflareTest(async () => ({
            // The global setup builds the actual adapter entrypoint and its asset manifest.
            wrangler: { configPath: "./dist/server/wrangler.json" },
            remoteBindings: false,
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await migrations(),
                PUBLISH_API_KEY: "test-bootstrap-key",
                GOOGLE_SITE_VERIFICATION: "google-test",
                BING_SITE_VERIFICATION: "bing-test",
                INDEXNOW_KEY: "test-indexnow-key",
              },
            },
          })),
        ],
        test: {
          name: "pages",
          include: ["test/pages*.test.ts", "test/api*.test.ts", "test/agent*.test.ts", "test/layout*.test.ts"],
          globalSetup: "./test/pages-global-setup.ts",
        },
      }),
    ],
  },
});
