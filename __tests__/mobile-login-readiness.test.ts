import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/mobile/auth/readiness/route";

const { queryRaw, limit } = vi.hoisted(() => ({ queryRaw: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ prisma: { $queryRaw: queryRaw } }));
vi.mock("@/lib/api/request-rate-limit", () => ({ requestLimitResponse: limit }));

const origin = "https://sandbox.example.test";
const path = "/api/mobile/auth/readiness";
const request = (expected = origin) => new NextRequest(origin + path, { headers: { Origin: expected } });
const ready = { callback: true, mail: true, audience: true, restrictedAudience: true, schema: true };

describe("mobile login readiness", () => {
  beforeEach(() => {
    vi.stubEnv("PING_CHAT_MOBILE_ENABLED", "true");
    vi.stubEnv("NEXTAUTH_URL", origin);
    vi.stubEnv("AUTH_URL", undefined);
    vi.stubEnv("NEXTAUTH_SECRET", "test-session-secret-only");
    vi.stubEnv("RESEND_API_KEY", "re_synthetic");
    vi.stubEnv("EMAIL_FROM", "Ping Chat QA <sender@example.test>");
    vi.stubEnv("ALLOWED_EMAILS_REQUIRED", "true");
    vi.stubEnv("ALLOWED_EMAILS", "owner@example.test");
    limit.mockResolvedValue(null);
    queryRaw.mockResolvedValue([{ ready: true }]);
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("returns only readiness flags and never caches them", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/no-store/);
    expect(await response.json()).toEqual({ success: true, data: ready });
    expect(limit).toHaveBeenCalledExactlyOnceWith("authReadiness", expect.any(String));
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("explains when the expected origin, mail, and allowlist are unavailable", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("ALLOWED_EMAILS", "  ,invalid-address ");
    const response = await GET(request("https://different.example.test"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      success: false, data: { callback: false, mail: false, audience: false, restrictedAudience: true, schema: null },
    });
    expect(limit).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("does not require an allowlist on deployments that allow sign-up", async () => {
    vi.stubEnv("ALLOWED_EMAILS_REQUIRED", "");
    vi.stubEnv("ALLOWED_EMAILS", "");
    const response = await GET(request());
    expect(await response.json()).toEqual({ success: true, data: { ...ready, restrictedAudience: false } });
  });

  it("reports whether the allowlist still fails closed when its entries are removed", async () => {
    vi.stubEnv("ALLOWED_EMAILS_REQUIRED", "");
    expect((await GET(request()).then(response => response.json())).data).toEqual({ ...ready, restrictedAudience: false });
    vi.stubEnv("ALLOWED_EMAILS_REQUIRED", "true");
    vi.stubEnv("ALLOWED_EMAILS", "");
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect((await response.json()).data).toEqual({ ...ready, audience: false, schema: null });
  });

  it("rejects an Auth.js URL that would override the app's callback origin", async () => {
    vi.stubEnv("AUTH_URL", "https://different.example.test");
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect((await response.json()).data.callback).toBe(false);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("fails closed when the login schema is incomplete", async () => {
    queryRaw.mockResolvedValue([{ ready: false }]);
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, data: { ...ready, schema: false } });
  });

  it("does not probe the database on a rate-limit failure or when mobile is disabled", async () => {
    const limited = NextResponse.json({ success: false, error: "RATE_LIMITED" }, { status: 429 });
    limit.mockResolvedValue(limited);
    expect(await GET(request())).toBe(limited);
    vi.stubEnv("PING_CHAT_MOBILE_ENABLED", "false");
    expect((await GET(request())).status).toBe(404);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
