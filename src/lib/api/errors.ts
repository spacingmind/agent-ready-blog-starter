export type ApiErrorCode =
  | "unauthorized"
  | "insufficient_scope"
  | "not_found"
  | "method_not_allowed"
  | "version_conflict"
  | "slug_taken"
  | "translation_conflict"
  | "media_referenced"
  | "too_large"
  | "unsupported_media"
  | "validation_failed"
  | "rate_limited"
  | "bad_request"
  | "internal_error"
  | "ai_unavailable";

export interface ApiErrorDetails {
  fields?: Record<string, string>;
  current_version?: number;
  article_ids?: string[];
  retry_after?: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: ApiErrorDetails | undefined;

  constructor(status: number, code: ApiErrorCode, message: string, details?: ApiErrorDetails) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ?? {}),
      },
    };
  }
}

export function apiErrorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    };
    if (err.details?.retry_after !== undefined) {
      headers["Retry-After"] = String(err.details.retry_after);
    }
    return new Response(JSON.stringify(err.toJSON()), { status: err.status, headers });
  }
  console.error("Unhandled API error:", err);
  return new Response(
    JSON.stringify({ error: { code: "internal_error", message: "Internal server error" } }),
    {
      status: 500,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
