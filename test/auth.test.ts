import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hashApiKey, timingSafeEqualHex, authenticateRequest, requireScope, createApiKey, listApiKeys, revokeApiKey } from "../src/lib/auth/keys";
import { ApiError } from "../src/lib/api/errors";
import { checkWriteRateLimit, resetRateLimits, parseExpectedVersion } from "../src/lib/api/http";

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec("DELETE FROM api_keys;");
  resetRateLimits();
});

describe("auth", () => {
  it("hashes and compares", async () => {
    const h = await hashApiKey("abc");
    expect(h).toHaveLength(64);
    expect(timingSafeEqualHex(h, h)).toBe(true);
    expect(timingSafeEqualHex(h, await hashApiKey("def"))).toBe(false);
  });
  it("bootstrap key", async () => {
    const env2 = { PUBLISH_API_KEY: "secret" } as any;
    const req = new Request("http://x", { headers: { Authorization: "Bearer secret" } });
    const k = await authenticateRequest(env.DB, env2, req);
    expect(k.isBootstrap).toBe(true);
    expect(k.scopes).toContain("admin");
  });
  it("missing/malformed/bad", async () => {
    const env2 = {} as any;
    await expect(authenticateRequest(env.DB, env2, new Request("http://x"))).rejects.toBeInstanceOf(ApiError);
    await expect(authenticateRequest(env.DB, env2, new Request("http://x", { headers: { Authorization: "Basic x" } }))).rejects.toBeInstanceOf(ApiError);
    const req = new Request("http://x", { headers: { Authorization: "Bearer nope" } });
    await expect(authenticateRequest(env.DB, env2, req)).rejects.toBeInstanceOf(ApiError);
  });
  it("D1 key create/list/revoke", async () => {
    const { record, rawKey } = await createApiKey(env.DB, { name: "k", scopes: ["read_drafts"] });
    expect(rawKey.startsWith("blog_")).toBe(true);
    expect(record.keyPrefix).toBe(rawKey.slice(0, 12));
    const list = await listApiKeys(env.DB);
    expect(list[0]!.id).toBe(record.id);
    expect((list[0] as any)?.key_hash).toBeUndefined();
    // authenticate with raw key
    const req = new Request("http://x", { headers: { Authorization: `Bearer ${rawKey}` } });
    const k = await authenticateRequest(env.DB, {} as any, req);
    expect(k.id).toBe(record.id);
    // revoke
    await revokeApiKey(env.DB, record.id);
    await expect(authenticateRequest(env.DB, {} as any, req)).rejects.toBeInstanceOf(ApiError);
  });
  it("revoked key 401 and not found", async () => {
    await expect(revokeApiKey(env.DB, "nope")).rejects.toBeInstanceOf(ApiError);
  });
  it("requireScope 403", () => {
    const k = { id: "x", name: "x", scopes: ["read_drafts"], isBootstrap: false } as any;
    expect(() => requireScope(k, "write")).toThrow(ApiError);
  });
  it("rate limit", () => {
    checkWriteRateLimit("k", 2);
    checkWriteRateLimit("k", 2);
    expect(() => checkWriteRateLimit("k", 2)).toThrow(ApiError);
    resetRateLimits();
    checkWriteRateLimit("k", 2);
  });
  it("parseExpectedVersion", () => {
    const r = new Request("http://x", { headers: { "If-Match": '"v3"' } });
    expect(parseExpectedVersion(r)).toBe(3);
    const r2 = new Request("http://x");
    expect(parseExpectedVersion(r2, 5)).toBe(5);
    expect(() => parseExpectedVersion(new Request("http://x", { headers: { "If-Match": '"v3"' } }), 4)).toThrow(ApiError);
  });
});
