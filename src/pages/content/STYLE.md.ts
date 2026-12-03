import type { APIRoute } from "astro";
import styleMd from "../../../content/STYLE.md?raw";

export const GET: APIRoute = () =>
  new Response(styleMd, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
