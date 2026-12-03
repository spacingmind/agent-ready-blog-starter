import type { APIRoute } from "astro";
import { buildFrontmatterSchema } from "../../../lib/api/openapi";

export const GET: APIRoute = () => {
  return new Response(JSON.stringify(buildFrontmatterSchema(), null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/schema+json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
