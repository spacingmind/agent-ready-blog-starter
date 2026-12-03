import { describe, expect, it } from "vitest";
import { excerptFromMarkdown, renderMarkdown } from "../src/lib/markdown";

describe("renderMarkdown", () => {
  it("markdown_sanitized_script_stripped", () => {
    const html = renderMarkdown(
      '## Hi\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))\n\n![a](data:text/html,x)',
    );
    // Raw HTML is escaped to text, never emitted as live tags or attributes.
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).not.toMatch(/src="data:/i);
    expect(html).toContain("<h2>Hi</h2>");
  });

  it("demotes body H1 to H2 (single_h1_rule)", () => {
    expect(renderMarkdown("# Title")).toContain("<h2>Title</h2>");
    expect(renderMarkdown("# Title")).not.toContain("<h1");
  });

  it("external links get noopener and rel hints; internal links never nofollow", () => {
    const html = renderMarkdown('[a](https://x.test "nofollow sponsored") [b](/en/blog/x "nofollow")');
    expect(html).toMatch(/<a href="https:\/\/x\.test" rel="noopener nofollow sponsored" target="_blank">a<\/a>/);
    expect(html).toContain('<a href="/en/blog/x">b</a>');
  });

  it("images are lazy with alt text; code blocks keep language class", () => {
    const html = renderMarkdown("![A cat](https://x.test/c.png)\n\n```ts\nconst a = 1;\n```");
    expect(html).toContain('alt="A cat"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('class="language-ts"');
  });

  it("excerpt strips markdown", () => {
    expect(excerptFromMarkdown("## H\n\nHello **world** [link](/x).\n\nSecond paragraph.", 160)).toBe("Hello world link.");
    expect(excerptFromMarkdown("## Only a heading", 160)).toBe("Only a heading");
  });

  it("blocks protocol-relative, backslash and entity-encoded scheme URLs", () => {
    const html = renderMarkdown(
      [
        "[a](//evil.com/x)",
        "![b](//evil.com/t.png)",
        "[c](/\\evil.com/x)",
        "[d](&#106;avascript:alert(1))",
        "[e](<&#x09;javascript:alert(1)>)",
      ].join("\n\n"),
    );
    expect(html).not.toMatch(/href="\/\//);
    expect(html).not.toMatch(/src="\/\//);
    expect(html).not.toMatch(/href="\/\\/);
    expect(html).not.toMatch(/javascript:/i);
  });

  it("trims link targets so external detection and sanitizing agree", () => {
    const html = renderMarkdown("[x](< https://evil.example>)");
    expect(html).toContain('rel="noopener"');
    expect(html).toContain('target="_blank"');
  });
});
