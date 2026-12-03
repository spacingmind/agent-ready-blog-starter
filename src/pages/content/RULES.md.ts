import type { APIRoute } from "astro";
import rulesMd from "../../../content/RULES.md?raw";

export const GET: APIRoute = () =>
  new Response(rulesMd, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
