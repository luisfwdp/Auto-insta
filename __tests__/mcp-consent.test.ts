import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const { issueAuthorizationCode, resolveAuthorizationRequest } = vi.hoisted(() => ({
  issueAuthorizationCode: vi.fn().mockResolvedValue("test-authorization-code"),
  resolveAuthorizationRequest: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "user_1" } }) }));
vi.mock("@/lib/db/client", () => ({ prisma: {} }));
vi.mock("@/lib/mcp/oauth", () => ({ issueAuthorizationCode, resolveAuthorizationRequest }));

import { POST } from "@/app/api/mcp/oauth/authorize/route";

function consent(decision: string, redirectUri: string) {
  resolveAuthorizationRequest.mockImplementation(async (request) => ({
    request,
    scopes: ["drafts:write"],
    client: { clientName: "Connector" },
  }));
  return POST(new NextRequest("https://www.pingchatbr.app/api/mcp/oauth/authorize", {
    method: "POST",
    headers: { cookie: "pingchat_mcp_consent=test-nonce", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      state: "test-state",
      decision,
      consent_nonce: "test-nonce",
      workspace_id: "workspace_1",
      redirect_uri: redirectUri,
      client_id: "client_1",
      code_challenge: "test-challenge",
    }),
  }));
}

describe("MCP authorization callback", () => {
  it.each([
    "https://chatgpt.com/connector/oauth/test",
    "https://claude.ai/api/mcp/auth_callback",
  ])("redirects a consent POST as GET to %s", async (redirectUri) => {
    const response = await consent("approve", redirectUri);
    expect(response.status).toBe(303);
    const target = new URL(response.headers.get("location")!);
    expect(target.href).toBe(`${redirectUri}?code=test-authorization-code&state=test-state`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(resolveAuthorizationRequest).toHaveBeenLastCalledWith(expect.objectContaining({ scope: undefined }));
  });

  it("returns a denial through a GET without issuing an authorization code", async () => {
    issueAuthorizationCode.mockClear();
    const response = await consent("deny", "https://claude.ai/api/mcp/auth_callback");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://claude.ai/api/mcp/auth_callback?error=access_denied&state=test-state");
    expect(issueAuthorizationCode).not.toHaveBeenCalled();
  });
});
