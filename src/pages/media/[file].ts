import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";

const FILE_RE = /^[a-f0-9]{64}\.(jpg|png|webp|gif|avif)$/;

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

function extFromFile(file: string): string {
  const i = file.lastIndexOf(".");
  return i === -1 ? "" : file.slice(i + 1);
}

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  if (ifNoneMatch.trim() === "*") return true;
  // Handle weak/strong and multiple values
  const parts = ifNoneMatch.split(",").map((p) => p.trim());
  return parts.some((p) => p === etag || p === `W/${etag}` || p.replace(/^W\//, "") === etag.replace(/^W\//, ""));
}

async function handle(fileParam: string | undefined, request: Request, headOnly: boolean): Promise<Response> {
  const file = fileParam ?? "";
  if (!FILE_RE.test(file)) return notFound();

  const key = `media/${file}`;
  const object = headOnly ? await env.MEDIA.head(key) : await env.MEDIA.get(key);
  if (!object) return notFound();

  const etag = object.httpEtag;
  if (etagMatches(request.headers.get("if-none-match"), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const ext = extFromFile(file);
  const contentType = object.httpMetadata?.contentType || CONTENT_TYPE_BY_EXT[ext] || "application/octet-stream";
  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("ETag", etag);
  headers.set("X-Content-Type-Options", "nosniff");
  if (typeof object.size === "number") headers.set("Content-Length", String(object.size));

  if (headOnly) {
    return new Response(null, { status: 200, headers });
  }

  // object is R2ObjectBody when from get()
  const body = (object as R2ObjectBody).body;
  return new Response(body, { status: 200, headers });
}

export const GET: APIRoute = async ({ params, request }) => handle(params.file, request, false);

export const HEAD: APIRoute = async ({ params, request }) => handle(params.file, request, true);
