import { handle } from "@astrojs/cloudflare/handler";
import { runMediaGc } from "./lib/media/gc";

export default {
  fetch: handle,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const rawTtl = (env as unknown as { MEDIA_GC_TTL_DAYS?: string }).MEDIA_GC_TTL_DAYS ?? "30";
    const parsed = Number.parseInt(rawTtl, 10);
    const ttlDays = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
    ctx.waitUntil(runMediaGc(env.DB, env.MEDIA, ttlDays));
  },
} satisfies ExportedHandler<Env>;
