export function buildOpenApiSpec(siteUrl: string): any {
  const schemas: any = {
    Article: { type: "object", properties: { id: { type: "string" }, translationKey: { type: "string" }, locale: { type: "string" }, slug: { type: "string" }, title: { type: "string" }, description: { type: "string" }, bodyMarkdown: { type: "string" }, coverMediaId: { type: ["string", "null"] }, author: { type: ["string", "null"] }, seoTitle: { type: ["string", "null"] }, seoDescription: { type: ["string", "null"] }, focusKeyword: { type: ["string", "null"] }, ogImageMediaId: { type: ["string", "null"] }, noindex: { type: "boolean" }, status: { type: "string", enum: ["draft", "published"] }, publishedAt: { type: ["string", "null"] }, version: { type: "integer" }, previewToken: { type: "string" }, createdAt: { type: "string" }, updatedAt: { type: "string" }, deletedAt: { type: ["string", "null"] }, tags: { type: "array", items: { type: "string" } } } },
    CreateArticleRequest: { type: "object", required: ["locale", "title", "bodyMarkdown"], properties: { id: { type: "string" }, translationKey: { type: "string" }, locale: { type: "string" }, slug: { type: "string" }, title: { type: "string" }, description: { type: "string" }, bodyMarkdown: { type: "string" }, coverMediaId: { type: ["string", "null"] }, author: { type: ["string", "null"] }, seoTitle: { type: ["string", "null"] }, seoDescription: { type: ["string", "null"] }, focusKeyword: { type: ["string", "null"] }, ogImageMediaId: { type: ["string", "null"] }, noindex: { type: "boolean" }, tags: { type: "array", items: { type: "string" } }, status: { type: "string", enum: ["draft", "published"] }, publishedAt: { type: ["string", "null"] } } },
    PatchArticleRequest: { type: "object", properties: { translationKey: { type: "string" }, locale: { type: "string" }, slug: { type: "string" }, title: { type: "string" }, description: { type: "string" }, bodyMarkdown: { type: "string" }, coverMediaId: { type: ["string", "null"] }, author: { type: ["string", "null"] }, seoTitle: { type: ["string", "null"] }, seoDescription: { type: ["string", "null"] }, focusKeyword: { type: ["string", "null"] }, ogImageMediaId: { type: ["string", "null"] }, noindex: { type: "boolean" }, tags: { type: "array", items: { type: "string" } }, version: { type: "integer" } } },
    PublishRequest: { type: "object", properties: { published_at: { type: "string" }, version: { type: "integer" } } },
    SeoWarning: { type: "object", properties: { code: { type: "string" }, field: { type: "string" }, message: { type: "string" } } },
    Media: { type: "object", properties: { id: { type: "string" }, sha256: { type: "string" }, r2Key: { type: "string" }, url: { type: "string" }, mime: { type: "string" }, sizeBytes: { type: "integer" }, width: { type: ["integer", "null"] }, height: { type: ["integer", "null"] }, alt: { type: "string" }, sourceUrl: { type: ["string", "null"] }, createdAt: { type: "string" }, unreferencedSince: { type: ["string", "null"] } } },
    ApiKey: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, keyPrefix: { type: "string" }, scopes: { type: "array", items: { type: "string" } }, createdAt: { type: "string" }, lastUsedAt: { type: ["string", "null"] }, revokedAt: { type: ["string", "null"] } } },
    CreateApiKeyRequest: { type: "object", required: ["name", "scopes"], properties: { name: { type: "string" }, scopes: { type: "array", items: { type: "string" } } } },
    CreateApiKeyResponse: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, key: { type: "string" }, keyPrefix: { type: "string" }, scopes: { type: "array", items: { type: "string" } }, createdAt: { type: "string" } } },
    TagCount: { type: "object", properties: { tag: { type: "string" }, count: { type: "integer" } } },
    SiteInfo: { type: "object", properties: { name: { type: "string" }, url: { type: "string" }, locales: { type: "array", items: { type: "string" } } } },
    ErrorResponse: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } } },
  };
  const paths: any = {};
  const mk = (method: string, path: string, op: any) => {
    paths[path] = paths[path] || {};
    paths[path][method] = op;
  };
  mk("get", "/api/v1/openapi.json", { responses: { 200: { description: "OK" } } });
  mk("get", "/api/v1/frontmatter.schema.json", { responses: { 200: { description: "OK" } } });
  mk("get", "/api/v1/site", { responses: { 200: { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/SiteInfo" } } } } } });
  mk("get", "/api/v1/articles", { parameters: [], responses: { 200: { description: "OK" } } });
  mk("post", "/api/v1/articles", { requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/CreateArticleRequest" } } } }, responses: { 201: { description: "Created" } } });
  mk("get", "/api/v1/articles/{id}", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Article" } } } } } });
  mk("put", "/api/v1/articles/{id}", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/CreateArticleRequest" } } } }, responses: { 200: { description: "OK" } } });
  mk("patch", "/api/v1/articles/{id}", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/PatchArticleRequest" } } } }, responses: { 200: { description: "OK" } } });
  mk("delete", "/api/v1/articles/{id}", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 204: { description: "No Content" } } });
  mk("post", "/api/v1/articles/{id}/publish", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/PublishRequest" } } } }, responses: { 200: { description: "OK" } } });
  mk("post", "/api/v1/articles/{id}/unpublish", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "OK" } } });
  mk("get", "/api/v1/articles/{id}/seo", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "OK" } } });
  mk("get", "/api/v1/tags", { responses: { 200: { description: "OK" } } });
  mk("get", "/api/v1/media", { responses: { 200: { description: "OK" } } });
  mk("post", "/api/v1/media", { responses: { 201: { description: "Created" } } });
  mk("delete", "/api/v1/media/{id}", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 204: { description: "No Content" } } });
  mk("get", "/api/v1/keys", { responses: { 200: { description: "OK" } } });
  mk("post", "/api/v1/keys", { requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/CreateApiKeyRequest" } } } }, responses: { 201: { description: "Created", content: { "application/json": { schema: { $ref: "#/components/schemas/CreateApiKeyResponse" } } } } } });
  mk("delete", "/api/v1/keys/{id}", { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 204: { description: "No Content" } } });
  return { openapi: "3.1.0", info: { title: "Agent-Ready Blog Content API", version: "1.0.0" }, servers: [{ url: siteUrl }], components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } }, schemas }, paths, security: [{ bearerAuth: [] }] };
}

export function buildFrontmatterSchema(): any {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      title: { type: "string" },
      locale: { type: "string" },
      slug: { type: "string" },
      translation_key: { type: "string" },
      description: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
      author: { type: "string" },
      cover: { type: "string" },
      cover_alt: { type: "string" },
      og_image: { type: "string" },
      og_image_alt: { type: "string" },
      seo_title: { type: "string" },
      seo_description: { type: "string" },
      focus_keyword: { type: "string" },
      noindex: { type: "boolean" },
    },
  };
}