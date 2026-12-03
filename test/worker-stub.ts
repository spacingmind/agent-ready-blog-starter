// Minimal Worker entry for service-level tests (no Astro build needed).
export default {
  fetch(): Response {
    return new Response("stub");
  },
} satisfies ExportedHandler;
