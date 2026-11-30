import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  context: vi.fn(), userFindUnique: vi.fn(), userFindMany: vi.fn(), userCount: vi.fn(), optOutUpsert: vi.fn(),
  eventFindFirst: vi.fn(), eventCreate: vi.fn(),
}));
vi.mock("@/lib/workspace-access", () => ({ getCurrentWorkspaceContext: mocks.context }));
vi.mock("@/lib/db/client", () => ({ prisma: {
  user: { findUnique: mocks.userFindUnique, findMany: mocks.userFindMany, count: mocks.userCount },
  announcementOptOut: { upsert: mocks.optOutUpsert },
  operationalEvent: { findFirst: mocks.eventFindFirst, create: mocks.eventCreate },
} }));

import { POST as broadcast } from "@/app/api/admin/broadcast/route";
import { GET, POST } from "@/app/unsubscribe/route";
import { unsubscribeToken, unsubscribeUrl, verifyUnsubscribeToken } from "@/lib/email/unsubscribe";

const fetchMock = vi.fn();
const link = (userId: string, token: string) => `https://app.test/unsubscribe?u=${userId}&t=${token}`;

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXTAUTH_SECRET", "anonymous-secret");
  vi.stubEnv("NEXTAUTH_URL", "https://app.test");
  vi.stubEnv("OPERATOR_EMAILS", "op@example.test");
  vi.stubEnv("RESEND_API_KEY", "anonymous-key");
  vi.stubEnv("EMAIL_FROM", "PING CHAT <contato@example.test>");
  mocks.optOutUpsert.mockResolvedValue({});
  mocks.userFindUnique.mockResolvedValue({ id: "user_a" });
});

describe("announcement unsubscribe link", () => {
  it("signs a link per user that another user's token cannot open", () => {
    const token = unsubscribeToken("user_a");
    expect(verifyUnsubscribeToken("user_a", token)).toBe(true);
    expect(verifyUnsubscribeToken("user_b", token)).toBe(false);
    expect(verifyUnsubscribeToken("user_a", "")).toBe(false);
    expect(unsubscribeUrl("user_a")).toBe(link("user_a", token));
  });

  it("shows a confirmation page without changing anything on GET", async () => {
    const response = await GET(new Request(link("user_a", unsubscribeToken("user_a"))));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Confirmar descadastro");
    expect(mocks.optOutUpsert).not.toHaveBeenCalled();
  });

  it("records nothing for a signed link whose user was deleted", async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    const response = await POST(new Request(link("user_a", unsubscribeToken("user_a")), { method: "POST" }));
    expect(response.status).toBe(200);
    expect(mocks.optOutUpsert).not.toHaveBeenCalled();
  });

  it("records the opt-out on POST, once", async () => {
    const response = await POST(new Request(link("user_a", unsubscribeToken("user_a")), { method: "POST" }));
    expect(response.status).toBe(200);
    expect(mocks.optOutUpsert).toHaveBeenCalledWith({ where: { userId: "user_a" }, create: { userId: "user_a" }, update: {} });
  });

  it("rejects a forged or missing token", async () => {
    for (const url of [link("user_a", "forged"), "https://app.test/unsubscribe"]) {
      expect((await GET(new Request(url))).status).toBe(400);
      expect((await POST(new Request(url, { method: "POST" }))).status).toBe(400);
    }
    expect(mocks.optOutUpsert).not.toHaveBeenCalled();
  });
});

describe("broadcast respects the opt-out", () => {
  it("only queries users who did not unsubscribe and gives each message its own link and header", async () => {
    mocks.context.mockResolvedValue({ userId: "user_op", workspaceId: "ws_1", role: "OWNER" });
    mocks.userFindUnique.mockResolvedValue({ email: "op@example.test" });
    mocks.userFindMany.mockResolvedValue([{ id: "user_a", email: "a@example.test" }]);
    mocks.eventFindFirst.mockResolvedValue(null);
    mocks.eventCreate.mockResolvedValue({});
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: [{ id: "1" }] })));

    const response = await broadcast(new NextRequest("https://app.test/api/admin/broadcast", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject: "Aviso geral", message: "Novidade no ar para todos.", confirm: "SEND" }),
    }));

    expect(response.status).toBe(200);
    expect(mocks.userFindMany.mock.calls[0][0].where).toMatchObject({ announcementOptOut: { is: null } });
    const [message] = JSON.parse(fetchMock.mock.calls[0][1].body);
    const url = unsubscribeUrl("user_a");
    expect(message.text).toContain(url);
    expect(message.html).toContain("cancelar comunicados");
    expect(message.headers).toEqual({ "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  });
});
