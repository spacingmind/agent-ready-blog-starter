import { describe, it, expect } from "vitest";
import { buildOpenApiSpec, buildFrontmatterSchema } from "../src/lib/api/openapi";

describe("openapi", () => {
  it("structure", () => {
    const spec = buildOpenApiSpec("https://example.com");
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBe("Agent-Ready Blog Content API");
    expect(spec.servers[0].url).toBe("https://example.com");
    expect(spec.components.securitySchemes.bearerAuth).toEqual({ type: "http", scheme: "bearer" });
  });
  it("paths", () => {
    const spec = buildOpenApiSpec("https://example.com");
    const expected = ["/api/v1/openapi.json","/api/v1/frontmatter.schema.json","/api/v1/site","/api/v1/articles","/api/v1/articles/{id}","/api/v1/articles/{id}/publish","/api/v1/articles/{id}/unpublish","/api/v1/articles/{id}/seo","/api/v1/tags","/api/v1/media","/api/v1/media/{id}","/api/v1/keys","/api/v1/keys/{id}"];
    for (const p of expected) expect(spec.paths[p]).toBeDefined();
  });
  it("schemas snake_case", () => {
    const spec = buildOpenApiSpec("https://example.com");
    expect(spec.components.schemas.Article.properties.body_markdown).toBeDefined();
    expect(spec.components.schemas.PublishRequest.properties.published_at).toBeDefined();
  });
  it("frontmatter schema", () => {
    const s = buildFrontmatterSchema();
    expect(s.$schema).toContain("2020-12");
    expect(s.properties.title).toBeDefined();
    expect(s.properties.noindex).toBeDefined();
  });
});