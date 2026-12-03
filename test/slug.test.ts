import { describe, expect, it } from "vitest";
import { isValidSlug, slugify } from "../src/lib/slug";

describe("slugify", () => {
  it("slug_vietnamese_diacritics_stripped", () => {
    expect(slugify("Tiếng Việt")).toBe("tieng-viet");
    expect(slugify("Đường đến thành công")).toBe("duong-den-thanh-cong");
  });
  it("is lowercase ascii kebab-case and at most 60 chars", () => {
    const s = slugify("A very long title ".repeat(10));
    expect(s.length).toBeLessThanOrEqual(60);
    expect(isValidSlug(s)).toBe(true);
    expect(slugify("  Hello,   World!! ")).toBe("hello-world");
  });
  it("returns empty when nothing usable", () => {
    expect(slugify("!!!")).toBe("");
  });
});

describe("reserved slugs", () => {
  it("rejects slugs that collide with /page/{n} and /tag/{tag} routes", () => {
    expect(isValidSlug("page")).toBe(false);
    expect(isValidSlug("tag")).toBe(false);
    expect(isValidSlug("pages")).toBe(true);
  });
});
