import { describe, expect, it } from "vitest";
import { serializeArticle } from "../src/lib/api/http";
import { buildFrontmatterSchema, buildOpenApiSpec } from "../src/lib/api/openapi";
import type { Article } from "../src/lib/content/types";

describe("openapi", () => {
  it("structure and security", () => {
    const spec = buildOpenApiSpec("https://example.com");
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBe("Agent-Ready Blog Content API");
    expect(spec.servers[0]?.url).toBe("https://example.com");
    expect(spec.components.securitySchemes.bearerAuth).toEqual({ type: "http", scheme: "bearer" });
    expect(spec.components.parameters.IfMatch).toBeDefined();
    expect(spec.components.headers.ETag).toBeDefined();
    const errorCodes = (
      (spec.components.schemas.ErrorResponse as { properties: { error: { properties: { code: { enum: string[] } } } } })
        .properties.error.properties.code.enum
    );
    expect(errorCodes).toContain("ai_unavailable");
  });

  it("paths and actual HTTP status codes", () => {
    const spec = buildOpenApiSpec("https://example.com");
    const expected = [
      "/api/v1/openapi.json",
      "/api/v1/frontmatter.schema.json",
      "/api/v1/site",
      "/api/v1/articles",
      "/api/v1/articles/{id}",
      "/api/v1/articles/{id}/publish",
      "/api/v1/articles/{id}/unpublish",
      "/api/v1/articles/{id}/seo",
      "/api/v1/articles/{id}/cover",
      "/api/v1/tags",
      "/api/v1/media",
      "/api/v1/media/{id}",
      "/api/v1/keys",
      "/api/v1/keys/{id}",
    ];
    for (const p of expected) expect(spec.paths[p]).toBeDefined();

    // DELETE routes return 200 JSON (not 204)
    const delArticle = (spec.paths["/api/v1/articles/{id}"] as Record<string, { responses: Record<string, unknown> }>).delete!;
    expect(delArticle.responses["200"]).toBeDefined();
    expect(delArticle.responses["204"]).toBeUndefined();
    const delMedia = (spec.paths["/api/v1/media/{id}"] as Record<string, { responses: Record<string, unknown> }>).delete!;
    expect(delMedia.responses["200"]).toBeDefined();
    expect(delMedia.responses["409"]).toBeDefined();
    const delKey = (spec.paths["/api/v1/keys/{id}"] as Record<string, { responses: Record<string, unknown> }>).delete!;
    expect(delKey.responses["200"]).toBeDefined();

    // List articles documents query params & pagination envelope
    const listArticles = (spec.paths["/api/v1/articles"] as Record<string, { parameters: Array<{ name: string }> }>).get!;
    expect(listArticles.parameters.map((p) => p.name)).toEqual(["locale", "status", "tag", "q", "cursor", "limit"]);

    // Cover generation endpoint
    const cover = (spec.paths["/api/v1/articles/{id}/cover"] as Record<string, { responses: Record<string, unknown> }>).post!;
    expect(cover.responses["200"]).toBeDefined();
    expect(cover.responses["409"]).toBeDefined();
    expect(cover.responses["503"]).toBeDefined();
    const schemas = spec.components.schemas as Record<string, any>;
    expect(schemas.GenerateCoverRequest.properties.mode.enum).toEqual(["attach", "background"]);
    expect(schemas.GenerateCoverResponse.required).toEqual(["media", "deduplicated", "attached"]);
    expect(schemas.GenerateCoverResponse.properties.attached).toEqual({ type: "boolean" });
  });

  it("Article schema matches serializeArticle keys exactly (no drift)", () => {
    const spec = buildOpenApiSpec("https://example.com");
    const sample: Article = {
      id: "a1",
      translationKey: "tk1",
      locale: "en",
      slug: "hello",
      title: "Hello",
      description: "Desc",
      bodyMarkdown: "Body",
      coverMediaId: null,
      author: null,
      seoTitle: null,
      seoDescription: null,
      focusKeyword: null,
      ogImageMediaId: null,
      noindex: false,
      status: "draft",
      publishedAt: null,
      version: 1,
      previewToken: "secret-tok",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      deletedAt: null,
      tags: [],
    };
    const serializedKeys = Object.keys(serializeArticle(sample, "https://example.com")).sort();
    const schemaProps = Object.keys(
      (spec.components.schemas.Article as { properties: Record<string, unknown> }).properties,
    ).sort();
    expect(schemaProps).toEqual(serializedKeys);
    expect(schemaProps).not.toContain("preview_token");
    expect(schemaProps).not.toContain("deleted_at");
    expect(schemaProps).toContain("preview_url");
    expect(schemaProps).toContain("url");

    // SiteInfo includes scopes and links
    const siteProps = (spec.components.schemas.SiteInfo as { properties: Record<string, unknown> }).properties;
    expect(siteProps.scopes).toBeDefined();
    expect(siteProps.links).toBeDefined();

    // ErrorResponse includes details
    const errProps = (
      (spec.components.schemas.ErrorResponse as { properties: { error: { properties: Record<string, unknown> } } })
        .properties.error.properties
    );
    expect(errProps.current_version).toBeDefined();
    expect(errProps.fields).toBeDefined();
    expect(errProps.article_ids).toBeDefined();
  });

  it("frontmatter schema", () => {
    const s = buildFrontmatterSchema() as { $schema: string; properties: Record<string, unknown> };
    expect(s.$schema).toContain("2020-12");
    expect(s.properties.title).toBeDefined();
    expect(s.properties.noindex).toBeDefined();
  });
});
