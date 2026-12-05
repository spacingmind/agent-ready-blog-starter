import { describe, expect, it } from "vitest";
import editorialCss from "../src/styles/themes/editorial.css?raw";
import minimalCss from "../src/styles/themes/minimal.css?raw";
import techCss from "../src/styles/themes/tech.css?raw";
import {
  COVER_THEME_TOKENS,
  buildCoverFrameHtml,
  dataUri,
  escapeHtml,
  fillCoverTemplate,
  imageMime,
  siteMonogram,
  titleFontSize,
} from "../scripts/cover-frame";

describe("cover frame", () => {
  it("escapes HTML in titles and eyebrows, keeps Vietnamese diacritics", () => {
    const html = buildCoverFrameHtml({
      title: `Vì sao "Rust" <script>alert(1)</script> & an toàn?`,
      eyebrow: "hiệu năng <b>",
      siteName: "Blog <i>",
      siteLabel: "example.com/vi/blog",
      locale: "vi",
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<i>");
    expect(html).toContain("Vì sao &quot;Rust&quot; &lt;script&gt;alert(1)&lt;/script&gt; &amp; an toàn?");
    expect(html).toContain("hiệu năng &lt;b&gt;");
    expect(html).toContain('<html lang="vi">');
  });

  it("uses the gradient fallback without a background and never requests network resources", () => {
    const html = buildCoverFrameHtml({ title: "T", siteLabel: "x/blog", locale: "en" });
    expect(html).toContain("bg-fallback");
    expect(html).not.toMatch(/(?:src|href)="https?:/);
    expect(html).not.toMatch(/url\(\s*["']?https?:/);
    expect(html).not.toContain("@import");
    const withBg = buildCoverFrameHtml({ title: "T", siteLabel: "x/blog", locale: "en", backgroundDataUri: "data:image/png;base64,AA==" });
    expect(withBg).toContain('class="bg" src="data:image/png;base64,AA=="');
    expect(withBg).not.toContain("bg-fallback\"");
  });

  it("shrinks the title font for long titles and clamps to four lines", () => {
    expect(titleFontSize("Short title")).toBe(68);
    expect(titleFontSize("x".repeat(70))).toBeLessThan(titleFontSize("x".repeat(40)));
    expect(titleFontSize("x".repeat(200))).toBe(38);
    expect(buildCoverFrameHtml({ title: "x".repeat(200), siteLabel: "s", locale: "en" })).toContain("-webkit-line-clamp: 4");
    expect(escapeHtml("'a'")).toBe("&#39;a&#39;");
  });

  it("sniffs image types for data URIs", () => {
    expect(imageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(imageMime(new Uint8Array([0xff, 0xd8, 0xff]))).toBe("image/jpeg");
    expect(imageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(imageMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe("image/svg+xml");
    expect(imageMime(new TextEncoder().encode('<?xml version="1.0"?><svg></svg>'))).toBe("image/svg+xml");
    expect(imageMime(new Uint8Array([1, 2, 3]))).toBe("application/octet-stream");
    expect(dataUri(new Uint8Array([1, 2, 3]), "image/png")).toBe("data:image/png;base64,AQID");
  });

  it("draws a monogram mark when there is no logo, and the logo when there is", () => {
    expect(siteMonogram("  my blog")).toBe("M");
    expect(siteMonogram("")).toBe("");
    const mark = buildCoverFrameHtml({ title: "T", siteName: "Đức blog", siteLabel: "s", locale: "en" });
    expect(mark).toContain('<span class="mark">Đ</span>');
    expect(mark).not.toContain('class="logo"');
    const logo = buildCoverFrameHtml({ title: "T", siteName: "Blog", siteLabel: "s", locale: "en", logoDataUri: "data:image/svg+xml;base64,AA==" });
    expect(logo).toContain('<img class="logo" src="data:image/svg+xml;base64,AA=="');
    expect(logo).not.toContain('class="mark"');
  });

  it("follows the theme preset, accent override and font stack", () => {
    const tech = buildCoverFrameHtml({ title: "T", siteLabel: "s", locale: "en", theme: "tech" });
    expect(tech).toContain(COVER_THEME_TOKENS.tech.accent);
    expect(tech).not.toContain(COVER_THEME_TOKENS.editorial.accent);
    const custom = buildCoverFrameHtml({ title: "T", siteLabel: "s", locale: "en", accentColor: "#ff00aa", fontFamily: 'Inter, "Segoe UI"; } body { display:none' });
    expect(custom).toContain("#ff00aa");
    expect(custom).toContain('font-family: Inter, "Segoe UI"  body  display:none');
    expect(custom).not.toContain("} body {");
    const badAccent = buildCoverFrameHtml({ title: "T", siteLabel: "s", locale: "en", accentColor: "red; } *{" });
    expect(badAccent).toContain(COVER_THEME_TOKENS.editorial.accent);
  });

  it("keeps the frame tokens in sync with the theme CSS files", () => {
    const css = { editorial: editorialCss, minimal: minimalCss, tech: techCss } as const;
    for (const theme of ["editorial", "minimal", "tech"] as const) {
      // The first block of each theme file holds the light-mode tokens.
      const light = css[theme].split("@media")[0]!;
      const token = (name: string) => light.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,6})`))?.[1]?.toLowerCase();
      const t = COVER_THEME_TOKENS[theme];
      expect({ bg: token("bg"), bgSub: token("bg-sub"), text: token("text"), muted: token("muted"), accent: token("accent") }).toEqual(t);
    }
  });

  it("fills template placeholders with escaped values", () => {
    const html = fillCoverTemplate("<h1>{{ title }}</h1><p>{{eyebrow}}</p><b>{{site}}</b><i lang=\"{{locale}}\">{{background}}</i><img src=\"{{logo}}\">{{unknown}}", {
      title: "Vì sao <Rust> & an toàn?",
      eyebrow: "rust",
      siteLabel: "example.com/vi/blog",
      locale: "vi",
      logoDataUri: "data:image/png;base64,AA==",
    });
    expect(html).toBe('<h1>Vì sao &lt;Rust&gt; &amp; an toàn?</h1><p>rust</p><b>example.com/vi/blog</b><i lang="vi"></i><img src="data:image/png;base64,AA==">{{unknown}}');
  });
});
