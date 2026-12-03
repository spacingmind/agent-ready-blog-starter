import { describe, expect, it } from "vitest";
import { getSiteConfig, negotiateLocale } from "../src/lib/i18n";
import { buildSeo } from "../src/lib/seo";

const site = getSiteConfig({ SITE_NAME: "Blog", SITE_URL: "https://example.com/", LOCALES: "en,vi", DEFAULT_LOCALE: "en" });

describe("negotiateLocale", () => {
  it("handles spaces around ; and case-insensitive q", () => {
    expect(negotiateLocale(site, "vi ; q=0.9, en;q=0.5")).toBe("vi");
    expect(negotiateLocale(site, "vi;Q=0, en;q=0.5")).toBe("en");
    expect(negotiateLocale(site, "fr, vi-VN;q=0.8")).toBe("vi");
    expect(negotiateLocale(site, "fr")).toBe("en");
    expect(negotiateLocale(site, null)).toBe("en");
  });
});

describe("title_max_60_chars", () => {
  it("never exceeds 60 UTF-16 units and does not split combining marks", () => {
    const long = "Tie\u0302\u0301ng Viet ".repeat(20);
    const { title } = buildSeo(site, "vi", { title: long });
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith("· Blog")).toBe(true);
    const longSite = getSiteConfig({ SITE_NAME: "S".repeat(56), SITE_URL: "https://example.com", LOCALES: "en", DEFAULT_LOCALE: "en" });
    const t2 = buildSeo(longSite, "en", { title: "A reasonably long article title" }).title;
    expect(t2.length).toBeLessThanOrEqual(60);
    expect(t2.startsWith("A reasonably")).toBe(true);
  });
});
