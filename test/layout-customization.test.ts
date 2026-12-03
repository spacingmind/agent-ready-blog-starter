import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { THEME_INIT_CSP_HASH, THEME_INIT_SCRIPT } from "../src/lib/theme-script";
import { HOME_LAYOUTS, resolveSiteConfig, THEME_PRESETS } from "../src/site.config";

const worker = (exports as typeof exports & { default: Fetcher }).default;

async function req(path: string, init?: RequestInit) {
  return worker.fetch(`https://example.com${path}`, init);
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("Layout & Customization E2E (built Worker)", () => {
  it("theme_presets_render_all_layouts: presets and home layouts are valid and render cleanly", async () => {
    for (const theme of THEME_PRESETS) {
      for (const layout of HOME_LAYOUTS) {
        const cfg = resolveSiteConfig({ THEME: theme, HOME_LAYOUT: layout });
        expect(cfg.theme).toBe(theme);
        expect(cfg.homeLayout).toBe(layout);
      }
    }
    const home = await req("/en/blog");
    expect(home.status).toBe(200);
    const html = await home.text();
    expect(html).toContain('data-theme="editorial"');
    expect(html).toContain('data-home-layout="list"');
    expect(html).toContain("article-list--list");
  });

  it("toc_from_h2_h3: sample article renders sticky TOC linking to heading IDs", async () => {
    const res = await req("/en/blog/welcome-to-your-agent-ready-blog");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('class="post-shell post-shell--with-toc"');
    expect(html).toContain('<aside class="post-toc"><nav class="toc"');
    expect(html).toContain('href="#what-makes-a-blog-agent-ready"');
    expect(html).toContain('<h2 id="what-makes-a-blog-agent-ready">');
    expect(html).toContain("min read");
    expect(html).toContain('class="author-box"');
  });

  it("dark_mode_toggle_no_flash: inline init script in head matches CSP hash and toggle + /ui.js exist", async () => {
    const res = await req("/en/blog/welcome-to-your-agent-ready-blog");
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain(THEME_INIT_CSP_HASH);
    expect(csp).not.toContain("script-src 'unsafe-inline'");

    const html = await res.text();
    const headEnd = html.indexOf("</head>");
    const scriptIdx = html.indexOf(THEME_INIT_SCRIPT);
    expect(scriptIdx).toBeGreaterThan(0);
    expect(scriptIdx).toBeLessThan(headEnd);
    expect(html).toContain("data-theme-toggle");
    expect(html).toContain('<script src="/ui.js" defer></script>');

    const uiJs = await req("/ui.js");
    expect(uiJs.status).toBe(200);
    expect(await uiJs.text()).toContain("data-theme-toggle");
  });

  it("copy_code_button_present: fenced code block has copy button and render-time highlight spans", async () => {
    const res = await req("/en/blog/welcome-to-your-agent-ready-blog");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('class="code-block"');
    expect(html).toContain('class="copy-code-btn"');
    expect(html).toContain("data-copy-code");
  });
});
