export interface OpenApiDocument {
  openapi: "3.1.0";
  info: { title: string; version: string; description: string };
  servers: Array<{ url: string }>;
  components: {
    securitySchemes: Record<string, unknown>;
    parameters: Record<string, unknown>;
    headers: Record<string, unknown>;
    schemas: Record<string, unknown>;
  };
  paths: Record<string, Record<string, unknown>>;
  security: Array<Record<string, string[]>>;
}

export function buildOpenApiSpec(siteUrl: string): OpenApiDocument {
  const errResp = (description: string) => ({
    description,
    content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
  });

  const schemas: Record<string, unknown> = {
    Article: {
      type: "object",
      required: [
        "id",
        "translation_key",
        "locale",
        "slug",
        "title",
        "description",
        "body_markdown",
        "noindex",
        "status",
        "version",
        "created_at",
        "updated_at",
        "tags",
        "preview_url",
        "url",
      ],
      properties: {
        id: { type: "string" },
        translation_key: { type: "string" },
        locale: { type: "string" },
        slug: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        body_markdown: { type: "string" },
        cover_media_id: { type: ["string", "null"] },
        author: { type: ["string", "null"] },
        seo_title: { type: ["string", "null"] },
        seo_description: { type: ["string", "null"] },
        focus_keyword: { type: ["string", "null"] },
        og_image_media_id: { type: ["string", "null"] },
        noindex: { type: "boolean" },
        status: { type: "string", enum: ["draft", "published"] },
        published_at: { type: ["string", "null"], format: "date-time" },
        version: { type: "integer" },
        created_at: { type: "string", format: "date-time" },
        updated_at: { type: "string", format: "date-time" },
        tags: { type: "array", items: { type: "string" } },
        preview_url: { type: ["string", "null"] },
        url: { type: "string" },
      },
    },
    ArticleWithSeoWarnings: {
      allOf: [
        { $ref: "#/components/schemas/Article" },
        {
          type: "object",
          required: ["seo_warnings"],
          properties: {
            seo_warnings: { type: "array", items: { $ref: "#/components/schemas/SeoWarning" } },
          },
        },
      ],
    },
    ArticleListResponse: {
      type: "object",
      required: ["items", "next_cursor"],
      properties: {
        items: { type: "array", items: { $ref: "#/components/schemas/Article" } },
        next_cursor: { type: ["string", "null"] },
      },
    },
    CreateArticleRequest: {
      type: "object",
      required: ["locale", "title", "body_markdown"],
      properties: {
        translation_key: { type: "string" },
        locale: { type: "string" },
        slug: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        body_markdown: { type: "string" },
        cover_media_id: { type: ["string", "null"] },
        author: { type: ["string", "null"] },
        seo_title: { type: ["string", "null"] },
        seo_description: { type: ["string", "null"] },
        focus_keyword: { type: ["string", "null"] },
        og_image_media_id: { type: ["string", "null"] },
        noindex: { type: "boolean" },
        tags: { type: "array", items: { type: "string" } },
        status: { type: "string", enum: ["draft", "published"] },
        published_at: { type: ["string", "null"], format: "date-time" },
        version: { type: "integer" },
      },
    },
    PatchArticleRequest: {
      type: "object",
      properties: {
        translation_key: { type: "string" },
        locale: { type: "string" },
        slug: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        body_markdown: { type: "string" },
        cover_media_id: { type: ["string", "null"] },
        author: { type: ["string", "null"] },
        seo_title: { type: ["string", "null"] },
        seo_description: { type: ["string", "null"] },
        focus_keyword: { type: ["string", "null"] },
        og_image_media_id: { type: ["string", "null"] },
        noindex: { type: "boolean" },
        tags: { type: "array", items: { type: "string" } },
        version: { type: "integer" },
      },
    },
    PublishRequest: {
      type: "object",
      properties: {
        published_at: { type: "string", format: "date-time" },
        version: { type: "integer" },
      },
    },
    UnpublishRequest: {
      type: "object",
      properties: {
        version: { type: "integer" },
      },
    },
    DeleteArticleResponse: {
      type: "object",
      required: ["deleted", "hard"],
      properties: {
        deleted: { type: "boolean" },
        hard: { type: "boolean" },
      },
    },
    SeoWarning: {
      type: "object",
      required: ["code", "message"],
      properties: {
        code: {
          type: "string",
          description:
            "Warning code, such as title_too_short, title_too_long, description_missing, description_too_short, description_too_long, focus_keyword_missing_title, focus_keyword_missing_slug, focus_keyword_missing_first_paragraph, focus_keyword_missing_h2, no_internal_link, image_missing_alt, h1_in_body, body_too_short, or cover_missing.",
        },
        field: { type: "string" },
        message: { type: "string" },
      },
    },
    ArticleSeoResponse: {
      type: "object",
      required: ["article_id", "seo_warnings"],
      properties: {
        article_id: { type: "string" },
        seo_warnings: { type: "array", items: { $ref: "#/components/schemas/SeoWarning" } },
      },
    },
    GenerateCoverRequest: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          maxLength: 1000,
          description:
            "Abstract background description. Never include the title or ask for text: the house style is appended and the default prompt is a fixed mood phrase chosen from the tags.",
        },
        alt: {
          type: "string",
          maxLength: 500,
          description:
            "Alt text for the generated image. Defaults to 'Cover illustration for <title>' (attach) or 'Abstract background for <title>' (background).",
        },
        mode: {
          type: "string",
          enum: ["attach", "background"],
          default: "attach",
          description:
            "background: store a text-free AI background and return it without changing the article (compose the cover with `bun run blog cover`). attach: set the AI image as the cover.",
        },
        version: { type: "integer" },
      },
    },
    GenerateCoverResponse: {
      type: "object",
      required: ["media", "deduplicated", "attached"],
      description: "article and seo_warnings are present only when attached is true.",
      properties: {
        article: { $ref: "#/components/schemas/Article" },
        media: { $ref: "#/components/schemas/Media" },
        deduplicated: { type: "boolean" },
        attached: { type: "boolean" },
        seo_warnings: { type: "array", items: { $ref: "#/components/schemas/SeoWarning" } },
      },
    },
    Media: {
      type: "object",
      required: ["id", "sha256", "r2_key", "url", "mime", "size_bytes", "alt", "created_at"],
      properties: {
        id: { type: "string" },
        sha256: { type: "string" },
        r2_key: { type: "string" },
        url: { type: "string" },
        mime: { type: "string" },
        size_bytes: { type: "integer" },
        width: { type: ["integer", "null"] },
        height: { type: ["integer", "null"] },
        alt: { type: "string" },
        source_url: { type: ["string", "null"] },
        created_at: { type: "string", format: "date-time" },
        unreferenced_since: { type: ["string", "null"], format: "date-time" },
      },
    },
    MediaUploadResponse: {
      allOf: [
        { $ref: "#/components/schemas/Media" },
        {
          type: "object",
          required: ["deduplicated"],
          properties: { deduplicated: { type: "boolean" } },
        },
      ],
    },
    DeleteMediaResponse: {
      type: "object",
      required: ["deleted"],
      properties: { deleted: { type: "boolean" } },
    },
    ApiKey: {
      type: "object",
      required: ["id", "name", "key_prefix", "scopes", "created_at"],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        key_prefix: { type: "string" },
        scopes: {
          type: "array",
          items: { type: "string", enum: ["read_drafts", "write", "publish", "delete", "admin"] },
        },
        created_at: { type: "string", format: "date-time" },
        last_used_at: { type: ["string", "null"], format: "date-time" },
        revoked_at: { type: ["string", "null"], format: "date-time" },
      },
    },
    CreateApiKeyRequest: {
      type: "object",
      required: ["name", "scopes"],
      properties: {
        name: { type: "string" },
        scopes: {
          type: "array",
          items: { type: "string", enum: ["read_drafts", "write", "publish", "delete", "admin"] },
        },
      },
    },
    CreateApiKeyResponse: {
      allOf: [
        { $ref: "#/components/schemas/ApiKey" },
        {
          type: "object",
          required: ["key"],
          properties: { key: { type: "string", description: "Raw API key, shown once on creation" } },
        },
      ],
    },
    TagCount: {
      type: "object",
      required: ["tag", "count"],
      properties: {
        tag: { type: "string" },
        count: { type: "integer" },
      },
    },
    SiteInfo: {
      type: "object",
      required: ["name", "url", "locales", "default_locale", "scopes", "links"],
      properties: {
        name: { type: "string" },
        url: { type: "string" },
        locales: { type: "array", items: { type: "string" } },
        default_locale: { type: "string" },
        scopes: {
          type: "array",
          items: { type: "string", enum: ["read_drafts", "write", "publish", "delete", "admin"] },
        },
        links: {
          type: "object",
          required: ["style", "rules", "frontmatter_schema", "openapi"],
          properties: {
            style: { type: "string" },
            rules: { type: "string" },
            frontmatter_schema: { type: "string" },
            openapi: { type: "string" },
          },
        },
      },
    },
    ErrorResponse: {
      type: "object",
      required: ["error"],
      properties: {
        error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: {
              type: "string",
              enum: [
                "unauthorized",
                "insufficient_scope",
                "not_found",
                "method_not_allowed",
                "version_conflict",
                "slug_taken",
                "translation_conflict",
                "media_referenced",
                "too_large",
                "unsupported_media",
                "validation_failed",
                "rate_limited",
                "bad_request",
                "ai_unavailable",
                "internal_error",
              ],
            },
            message: { type: "string" },
            fields: { type: "object", additionalProperties: { type: "string" } },
            current_version: { type: "integer" },
            article_ids: { type: "array", items: { type: "string" } },
            retry_after: { type: "integer" },
          },
        },
      },
    },
  };

  const parameters: Record<string, unknown> = {
    ArticleId: { name: "id", in: "path", required: true, schema: { type: "string" } },
    IfMatch: {
      name: "If-Match",
      in: "header",
      required: false,
      description: 'Optimistic concurrency ETag (e.g. "v1")',
      schema: { type: "string" },
    },
  };

  const headers: Record<string, unknown> = {
    ETag: {
      description: 'Article version ETag (e.g. "v1")',
      schema: { type: "string" },
    },
  };

  const etagHeaders = { ETag: { $ref: "#/components/headers/ETag" } };

  const paths: Record<string, Record<string, unknown>> = {
    "/api/v1/openapi.json": {
      get: {
        security: [],
        summary: "OpenAPI 3.1 specification",
        responses: { 200: { description: "OpenAPI document" } },
      },
    },
    "/api/v1/frontmatter.schema.json": {
      get: {
        security: [],
        summary: "JSON Schema for article markdown frontmatter",
        responses: { 200: { description: "JSON Schema document" } },
      },
    },
    "/api/v1/site": {
      get: {
        summary: "Site configuration, caller scopes, and discovery links",
        responses: {
          200: {
            description: "Site info",
            content: { "application/json": { schema: { $ref: "#/components/schemas/SiteInfo" } } },
          },
          401: errResp("Unauthorized"),
        },
      },
    },
    "/api/v1/articles": {
      get: {
        summary: "List articles (drafts included only with read_drafts scope)",
        parameters: [
          { name: "locale", in: "query", schema: { type: "string" } },
          { name: "status", in: "query", schema: { type: "string", enum: ["draft", "published"] } },
          { name: "tag", in: "query", schema: { type: "string" } },
          { name: "q", in: "query", schema: { type: "string" } },
          { name: "cursor", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } },
        ],
        responses: {
          200: {
            description: "Paginated articles",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleListResponse" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
        },
      },
      post: {
        summary: "Create an article (requires write scope; publish scope if status=published)",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CreateArticleRequest" } } },
        },
        responses: {
          201: {
            description: "Created",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleWithSeoWarnings" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          409: errResp("Slug or translation conflict"),
          413: errResp("Body too large"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/articles/{id}": {
      get: {
        summary: "Get article by id",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }],
        responses: {
          200: {
            description: "Article",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/Article" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
        },
      },
      put: {
        summary: "Idempotent upsert article by client-assigned id",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }, { $ref: "#/components/parameters/IfMatch" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CreateArticleRequest" } } },
        },
        responses: {
          200: {
            description: "Updated",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleWithSeoWarnings" } } },
          },
          201: {
            description: "Created",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleWithSeoWarnings" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          409: errResp("Version, slug, or translation conflict"),
          413: errResp("Body too large"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
        },
      },
      patch: {
        summary: "Partially update an article",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }, { $ref: "#/components/parameters/IfMatch" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/PatchArticleRequest" } } },
        },
        responses: {
          200: {
            description: "Updated",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleWithSeoWarnings" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          409: errResp("Version, slug, or translation conflict"),
          413: errResp("Body too large"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
        },
      },
      delete: {
        summary: "Soft-delete article, or hard-delete with ?hard=true (requires delete scope)",
        parameters: [
          { $ref: "#/components/parameters/ArticleId" },
          { $ref: "#/components/parameters/IfMatch" },
          { name: "hard", in: "query", schema: { type: "boolean" } },
        ],
        responses: {
          200: {
            description: "Deleted",
            content: { "application/json": { schema: { $ref: "#/components/schemas/DeleteArticleResponse" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          409: errResp("Version conflict"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/articles/{id}/publish": {
      post: {
        summary: "Publish or schedule an article (requires publish scope)",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }, { $ref: "#/components/parameters/IfMatch" }],
        requestBody: {
          required: false,
          content: { "application/json": { schema: { $ref: "#/components/schemas/PublishRequest" } } },
        },
        responses: {
          200: {
            description: "Published",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleWithSeoWarnings" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          409: errResp("Version conflict"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/articles/{id}/unpublish": {
      post: {
        summary: "Unpublish an article back to draft (requires publish scope)",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }, { $ref: "#/components/parameters/IfMatch" }],
        requestBody: {
          required: false,
          content: { "application/json": { schema: { $ref: "#/components/schemas/UnpublishRequest" } } },
        },
        responses: {
          200: {
            description: "Unpublished",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/Article" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          409: errResp("Version conflict"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/articles/{id}/seo": {
      get: {
        summary: "Return non-blocking SEO lint warnings for an article",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }],
        responses: {
          200: {
            description: "SEO lint report",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ArticleSeoResponse" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
        },
      },
    },
    "/api/v1/articles/{id}/cover": {
      post: {
        summary: "Generate an abstract AI cover background, optionally attaching it as the cover (requires write scope)",
        parameters: [{ $ref: "#/components/parameters/ArticleId" }, { $ref: "#/components/parameters/IfMatch" }],
        requestBody: {
          required: false,
          content: { "application/json": { schema: { $ref: "#/components/schemas/GenerateCoverRequest" } } },
        },
        responses: {
          200: {
            description: "Cover generated",
            headers: etagHeaders,
            content: { "application/json": { schema: { $ref: "#/components/schemas/GenerateCoverResponse" } } },
          },
          400: errResp("Bad request"),
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          409: errResp("Version conflict"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
          503: errResp("AI unavailable"),
        },
      },
    },
    "/api/v1/tags": {
      get: {
        summary: "List tags with article counts",
        parameters: [{ name: "locale", in: "query", schema: { type: "string" } }],
        responses: {
          200: {
            description: "Tags list",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: { items: { type: "array", items: { $ref: "#/components/schemas/TagCount" } } },
                },
              },
            },
          },
          401: errResp("Unauthorized"),
        },
      },
    },
    "/api/v1/media": {
      get: {
        summary: "List uploaded media",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } },
          { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } },
        ],
        responses: {
          200: {
            description: "Media list",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: { items: { type: "array", items: { $ref: "#/components/schemas/Media" } } },
                },
              },
            },
          },
          401: errResp("Unauthorized"),
        },
      },
      post: {
        summary: "Upload media via multipart file or JSON source_url (requires write scope)",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file", "alt"],
                properties: {
                  file: { type: "string", format: "binary" },
                  alt: { type: "string" },
                },
              },
            },
            "application/json": {
              schema: {
                type: "object",
                required: ["source_url", "alt"],
                properties: {
                  source_url: { type: "string", format: "uri" },
                  alt: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "Deduplicated existing media",
            content: { "application/json": { schema: { $ref: "#/components/schemas/MediaUploadResponse" } } },
          },
          201: {
            description: "Uploaded",
            content: { "application/json": { schema: { $ref: "#/components/schemas/MediaUploadResponse" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          413: errResp("Too large"),
          415: errResp("Unsupported media"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/media/{id}": {
      delete: {
        summary: "Delete unreferenced media (requires delete scope; 409 if referenced)",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          200: {
            description: "Deleted",
            content: { "application/json": { schema: { $ref: "#/components/schemas/DeleteMediaResponse" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          409: errResp("Media referenced by an article"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/keys": {
      get: {
        summary: "List API keys (requires admin scope; never exposes raw keys)",
        responses: {
          200: {
            description: "API keys",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["items"],
                  properties: { items: { type: "array", items: { $ref: "#/components/schemas/ApiKey" } } },
                },
              },
            },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
        },
      },
      post: {
        summary: "Create a scoped API key (requires admin scope; raw key shown once)",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/CreateApiKeyRequest" } } },
        },
        responses: {
          201: {
            description: "Created",
            content: { "application/json": { schema: { $ref: "#/components/schemas/CreateApiKeyResponse" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          422: errResp("Validation failed"),
          429: errResp("Rate limited"),
        },
      },
    },
    "/api/v1/keys/{id}": {
      delete: {
        summary: "Revoke an API key (requires admin scope)",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          200: {
            description: "Revoked",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiKey" } } },
          },
          401: errResp("Unauthorized"),
          403: errResp("Insufficient scope"),
          404: errResp("Not found"),
          429: errResp("Rate limited"),
        },
      },
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "Agent-Ready Blog Content API",
      version: "1.0.0",
      description: "REST Content API v1 with scoped Bearer keys, optimistic concurrency, SEO lint, and R2 media.",
    },
    servers: [{ url: siteUrl }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
      parameters,
      headers,
      schemas,
    },
    paths,
    security: [{ bearerAuth: [] }],
  };
}

export function buildFrontmatterSchema(): Record<string, unknown> {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Article Frontmatter",
    type: "object",
    required: ["title", "locale"],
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
