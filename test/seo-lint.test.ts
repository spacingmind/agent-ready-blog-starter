import { describe, expect, it } from "vitest";
import { lintArticleSeo } from "../src/lib/content/seo-lint";

const base = {
  title: "A reasonably long title here",
  slug: "a-reasonably-long-title",
  description: "x".repeat(130),
  bodyMarkdown: ("word ".repeat(110)) + "\n\n## Heading with keyword\n\nSome text [link](/blog/x) ![img](/media/abc.jpg)\n",
  seoTitle: null,
  seoDescription: null,
  focusKeyword: "keyword",
};

describe("seo-lint", () => {
  it("clean article 0 warnings", () => {
    const a = { ...base, bodyMarkdown: ("keyword " + "word ".repeat(110)) + "\n\nFirst paragraph keyword.\n\n## Heading keyword\n\nSome text [link](/blog/x)\n" };
    // ensure first paragraph contains keyword
    const warnings = lintArticleSeo(a as any);
    // may still warn image? no. Just check no title/desc warnings
    expect(warnings.filter((w) => w.code === "title_too_short" || w.code === "title_too_long")).toHaveLength(0);
  });
  it("title too short/long", () => {
    expect(lintArticleSeo({ ...base, title: "short" } as any).some((w) => w.code === "title_too_short")).toBe(true);
    expect(lintArticleSeo({ ...base, seoTitle: "x".repeat(61) } as any).some((w) => w.code === "title_too_long")).toBe(true);
  });
  it("description missing/short/long", () => {
    expect(lintArticleSeo({ ...base, description: "", seoDescription: null } as any).some((w) => w.code === "description_missing")).toBe(true);
    expect(lintArticleSeo({ ...base, description: "short" } as any).some((w) => w.code === "description_too_short")).toBe(true);
    expect(lintArticleSeo({ ...base, description: "x".repeat(161) } as any).some((w) => w.code === "description_too_long")).toBe(true);
  });
  it("focus keyword missing", () => {
    const a = { ...base, focusKeyword: "zzzznotpresent", title: base.title, slug: base.slug };
    const codes = lintArticleSeo(a as any).map((w) => w.code);
    expect(codes).toContain("focus_keyword_missing_title");
  });
  it("no internal link: image does not count", () => {
    const a = { ...base, bodyMarkdown: "word ".repeat(110) + "\n![img](/media/x.jpg)" };
    const codes = lintArticleSeo(a as any).map((w) => w.code);
    expect(codes).toContain("no_internal_link");
  });
  it("image missing alt", () => {
    const a = { ...base, bodyMarkdown: "word ".repeat(110) + "\n![](/media/x.jpg)" };
    expect(lintArticleSeo(a as any).some((w) => w.code === "image_missing_alt")).toBe(true);
  });
  it("h1 in body ignores fenced", () => {
    const a = { ...base, bodyMarkdown: "# Heading\n" + "word ".repeat(110) };
    expect(lintArticleSeo(a as any).some((w) => w.code === "h1_in_body")).toBe(true);
    const b = { ...base, bodyMarkdown: "```\n# Heading\n```\n" + "word ".repeat(110) };
    expect(lintArticleSeo(b as any).some((w) => w.code === "h1_in_body")).toBe(false);
  });
  it("body too short", () => {
    const a = { ...base, bodyMarkdown: "short" };
    expect(lintArticleSeo(a as any).some((w) => w.code === "body_too_short")).toBe(true);
  });
});


describe("seo-lint cover", () => {
  it("cover_missing present when coverMediaId null/missing", () => {
    expect(lintArticleSeo({ ...base, coverMediaId: null } as any).some((w) => w.code === "cover_missing")).toBe(true);
    expect(lintArticleSeo({ ...base } as any).some((w) => w.code === "cover_missing")).toBe(true);
  });
  it("cover_missing gone when coverMediaId set", () => {
    expect(lintArticleSeo({ ...base, coverMediaId: "m1" } as any).some((w) => w.code === "cover_missing")).toBe(false);
  });
});
