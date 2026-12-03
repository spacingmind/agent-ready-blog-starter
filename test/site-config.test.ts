import { describe, expect, it } from "vitest";
import { isSafeHexColor, resolveSiteConfig, siteConfig, THEME_PRESETS, HOME_LAYOUTS } from "../src/site.config";

describe("site_config_vars_override", () => {
  it("overrides from valid env vars and falls back for invalid", () => {
    const cfg = resolveSiteConfig({
      SITE_NAME: "  Custom Blog  ",
      ACCENT_COLOR: "#2563eb",
      THEME: "minimal",
      HOME_LAYOUT: "grid",
    });
    expect(cfg.name).toBe("Custom Blog");
    expect(cfg.accentColor).toBe("#2563eb");
    expect(cfg.theme).toBe("minimal");
    expect(cfg.homeLayout).toBe("grid");

    const cfg2 = resolveSiteConfig({
      SITE_NAME: "   ",
      ACCENT_COLOR: "red; background:url(...)",
      THEME: "nope",
      HOME_LAYOUT: "nope",
    });
    expect(cfg2.name).toBe(siteConfig.name);
    expect(cfg2.accentColor).toBe(siteConfig.accentColor);
    expect(cfg2.theme).toBe(siteConfig.theme);
    expect(cfg2.homeLayout).toBe(siteConfig.homeLayout);

    // shorthand hex
    const cfg3 = resolveSiteConfig({ ACCENT_COLOR: "#09f", THEME: "tech", HOME_LAYOUT: "magazine" });
    expect(cfg3.accentColor).toBe("#09f");
    expect(cfg3.theme).toBe("tech");
    expect(cfg3.homeLayout).toBe("magazine");

    // editorial
    const cfg4 = resolveSiteConfig({ THEME: "editorial", HOME_LAYOUT: "list" });
    expect(cfg4.theme).toBe("editorial");
    expect(cfg4.homeLayout).toBe("list");
  });

  it("isSafeHexColor validates hex", () => {
    expect(isSafeHexColor("#2563eb")).toBe(true);
    expect(isSafeHexColor("#09f")).toBe(true);
    expect(isSafeHexColor("red; background:url(...)")).toBe(false);
  });

  it("exports presets", () => {
    expect(THEME_PRESETS).toEqual(["editorial", "minimal", "tech"]);
    expect(HOME_LAYOUTS).toEqual(["list", "grid", "magazine"]);
  });
});