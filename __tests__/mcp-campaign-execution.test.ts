import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  automation: { findFirst: vi.fn(), update: vi.fn() },
  dmLog: { findMany: vi.fn() },
  workspaceMember: { findUnique: vi.fn() },
  mcpGrant: { findFirst: vi.fn() },
  operationalEvent: { create: vi.fn() },
  $transaction: vi.fn(),
}));
const instagram = vi.hoisted(() => ({ getAllUserMedia: vi.fn(), getRecentMediaComments: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ prisma: db }));
vi.mock("@/lib/instagram/context", () => ({ createInstagramContext: vi.fn(async () => ({ provider: "META" })) }));
vi.mock("@/lib/instagram/read-content", () => instagram);

import { activateCommentDraft, campaignRevision, getCommentDelivery } from "@/lib/mcp/campaign-execution";

const actor = { userId: "operator", grantId: "oauth-grant" };
const campaign = {
  id: "campaign", workspaceId: "workspace", instagramAccountId: "profile",
  postId: "media", postUrl: "https://www.instagram.com/p/exemplo/", matchAnyPost: false,
  pendingNextReel: false, directMessageSince: null, isActive: false,
  requireFollow: true, openingDmEnabled: true, updatedAt: new Date("2026-12-09T10:00:00Z"),
  instagramAccount: { instagramId: "owner", workspaceId: "workspace" },
  trackedLinks: [{ label: "Entrar no grupo", position: 0, destinationUrl: "https://example.org/grupo" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  db.automation.findFirst.mockResolvedValueOnce(campaign).mockResolvedValueOnce(campaign).mockResolvedValue(null);
  db.workspaceMember.findUnique.mockResolvedValue({ role: "ADMIN" });
  db.mcpGrant.findFirst.mockResolvedValue({ id: "oauth-grant" });
  db.$transaction.mockImplementation((run) => run(db));
  instagram.getAllUserMedia.mockResolvedValue([{ id: "media", permalink: campaign.postUrl }]);
});

describe("MCP comment campaign execution", () => {
  it("activates the reviewed version with a scoped, audited transaction", async () => {
    await expect(activateCommentDraft("workspace", "campaign", campaignRevision(campaign), actor))
      .resolves.toMatchObject({ status: "ACTIVE", sendsImmediately: false });
    expect(db.mcpGrant.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: actor.grantId, workspaceId: "workspace", userId: actor.userId, revokedAt: null, scopes: { has: "campaigns:activate" } },
    }));
    expect(db.automation.update).toHaveBeenCalledWith({
      where: { id: "campaign", workspaceId: "workspace" }, data: { isActive: true },
    });
    expect(db.operationalEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      workspaceId: "workspace", payload: expect.objectContaining({ campaignId: "campaign", userId: actor.userId }),
    }) });
  });

  it("rejects a changed link during activation even if the campaign timestamp stayed the same", async () => {
    db.automation.findFirst.mockReset().mockResolvedValueOnce(campaign).mockResolvedValueOnce({
      ...campaign, trackedLinks: [{ ...campaign.trackedLinks[0], destinationUrl: "https://example.org/changed" }],
    });
    await expect(activateCommentDraft("workspace", "campaign", campaignRevision(campaign), actor)).rejects.toThrow("Campaign changed");
    expect(db.automation.update).not.toHaveBeenCalled();
  });

  it("rejects revoked grants, overlapping campaigns and posts from another profile", async () => {
    db.mcpGrant.findFirst.mockResolvedValueOnce(null);
    await expect(activateCommentDraft("workspace", "campaign", campaignRevision(campaign), actor)).rejects.toThrow("no longer authorized");
    db.automation.findFirst.mockResolvedValueOnce(campaign).mockResolvedValueOnce(campaign).mockResolvedValueOnce({ id: "overlap" });
    await expect(activateCommentDraft("workspace", "campaign", campaignRevision(campaign), actor)).rejects.toThrow("Another active campaign");
    db.automation.findFirst.mockResolvedValueOnce(campaign);
    instagram.getAllUserMedia.mockResolvedValueOnce([{ id: "other", permalink: campaign.postUrl }]);
    await expect(activateCommentDraft("workspace", "campaign", campaignRevision(campaign), actor)).rejects.toThrow("could not be verified");
    expect(db.automation.update).not.toHaveBeenCalled();
  });

  it("counts only the requested cohort and separates confirmed private replies from final links", async () => {
    const now = new Date();
    const before = new Date(now.getTime() - 1000);
    const comment = (id: string, userId: string, timestamp: Date = before) => ({
      id, from: { id: userId }, timestamp: timestamp.toISOString(),
    });
    instagram.getRecentMediaComments.mockResolvedValue([
      comment("c1", "a"), comment("c2", "b"), comment("c3", "c"),
      comment("c4", "owner"), comment("c5", "new", now), comment("c3", "c"),
    ]);
    db.dmLog.findMany.mockResolvedValue([
      { commentId: "c1", status: "SENT", dmSentAt: now, dmDeliveryUnconfirmed: false, publicReplySentAt: now },
      { commentId: "c2", status: "FAILED", dmDeliveryUnconfirmed: true, publicReplySentAt: null },
      { commentId: "reveal:a", status: "SENT", dmSentAt: now, dmDeliveryUnconfirmed: false },
    ]);
    const result = await getCommentDelivery("workspace", "campaign", before);
    expect(result).toMatchObject({
      commentsVisible: 3, recipientsIdentified: 3, initialDmSent: 1, initialDmUnconfirmed: 1,
      finalLinkRecipients: 1, publicRepliesSent: 1, commentsWithoutLog: 1,
    });
    expect(result).not.toHaveProperty("recipients");
    expect(db.dmLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      workspaceId: "workspace", instagramAccountId: "profile", automationId: "campaign",
      commentId: { in: ["c1", "reveal:a", "c2", "reveal:b", "c3", "reveal:c"] },
    } }));
  });
});
