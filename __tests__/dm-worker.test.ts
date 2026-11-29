import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const {
  mockPrisma,
  mockGetActiveInstagramStories,
  mockSendPrivateReply,
  mockSendPrivateReplyWithLinkButton,
  mockSendPrivateReplyWithButton,
  mockGetUserFollowStatus,
  mockSendDirectMessageWithButton,
  mockSendDirectMessage,
  mockSendDirectMessageWithLinkButton,
  mockDecryptToken,
  mockMatchKeywords,
  mockReserveDMSlot,
  mockReleaseDMSlot,
  mockQueueAdd,
  mockReserveWorkspaceDMSend,
  mockReleaseWorkspaceDMReservation,
} = vi.hoisted(() => ({
  mockPrisma: {
    zernioConnection: { findUnique: vi.fn() },
    postbackDelivery: { create: vi.fn(), createMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    automation: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    dmLog: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    instagramAccount: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    webhookEvent: {
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    operationalEvent: {
      create: vi.fn(),
    },
  },
  mockGetActiveInstagramStories: vi.fn(),
  mockSendPrivateReply: vi.fn(),
  mockSendPrivateReplyWithLinkButton: vi.fn(),
  mockSendPrivateReplyWithButton: vi.fn(),
  mockGetUserFollowStatus: vi.fn(),
  mockSendDirectMessageWithButton: vi.fn(),
  mockSendDirectMessage: vi.fn(),
  mockSendDirectMessageWithLinkButton: vi.fn(),
  mockDecryptToken: vi.fn(),
  mockMatchKeywords: vi.fn(),
  mockReserveDMSlot: vi.fn(),
  mockReleaseDMSlot: vi.fn(),
  mockQueueAdd: vi.fn(),
  mockReserveWorkspaceDMSend: vi.fn(),
  mockReleaseWorkspaceDMReservation: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/meta/client", () => ({
  getActiveInstagramStories: mockGetActiveInstagramStories,
  sendPrivateReply: mockSendPrivateReply,
  sendPrivateReplyWithLinkButton: mockSendPrivateReplyWithLinkButton,
  sendPrivateReplyWithButton: mockSendPrivateReplyWithButton,
  getUserFollowStatus: mockGetUserFollowStatus,
  sendDirectMessageWithButton: mockSendDirectMessageWithButton,
  sendDirectMessage: mockSendDirectMessage,
  sendDirectMessageWithLinkButton: mockSendDirectMessageWithLinkButton,
  sendCommentReply: vi.fn(),
  MetaApiError: class MetaApiError extends Error {
    code: number;
    constructor(
      code: number,
      _subcode: number | undefined,
      _fbTraceId: string | undefined,
      message: string
    ) {
      super(message);
      this.code = code;
      this.name = "MetaApiError";
    }
  },
  TokenExpiredError: class TokenExpiredError extends Error {
    name = "TokenExpiredError";
  },
  RateLimitError: class RateLimitError extends Error {
    name = "RateLimitError";
  },
}));

vi.mock("@/lib/meta/oauth", () => ({
  decryptToken: mockDecryptToken,
}));

vi.mock("@/lib/utils/keyword-matcher", () => ({
  matchKeywords: mockMatchKeywords,
}));

vi.mock("@/lib/utils/rate-limiter", () => ({
  reserveDMSlot: mockReserveDMSlot,
  releaseDMSlot: mockReleaseDMSlot,
}));

vi.mock("@/lib/billing/usage", () => ({
  reserveWorkspaceDMSend: mockReserveWorkspaceDMSend,
  releaseWorkspaceDMReservation: mockReleaseWorkspaceDMReservation,
}));

vi.mock("@/lib/ops/worker-health", () => ({
  recordWorkerAlert: vi.fn(),
}));

vi.mock("@/lib/queue/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/queue/client")>(),
  getDMQueue: () => ({
    add: mockQueueAdd,
  }),
  getRedisConnection: vi.fn(),
  POSTBACK_JOB_NAME: "process-postback",
  FOLLOWUP_JOB_NAME: "process-followup",
  MESSAGE_JOB_NAME: "process-message",
}));

vi.mock("bullmq", () => {
  function MockWorker(_name: string, processor: unknown) {
    (global as Record<string, unknown>).__dmWorkerProcessor = processor;
    return {
      on: vi.fn(),
      close: vi.fn(),
    };
  }
  return {
    Worker: MockWorker,
    UnrecoverableError: class UnrecoverableError extends Error {
      name = "UnrecoverableError";
    },
  };
});

import { MetaApiError, RateLimitError } from "@/lib/meta/client";
import { createDMWorker } from "../lib/queue/dm-worker";
import { getRedisConnection } from "@/lib/queue/client";
import { hashRecipientId } from "@/lib/tracking/server";
import { processInstagramWebhook } from "@/lib/queue/process-webhook";
import { classifySendError } from "@/lib/instagram/delivery-errors";
import { BillingError } from "@/lib/billing/config";
import * as commercialMessaging from "@/lib/billing/commercial-messaging";

const usagePeriodStart = new Date("2026-05-01T00:00:00.000Z");

const mockAutomation = {
  id: "auto_789",
  workspaceId: "workspace_123",
  instagramAccountId: "ig_account_row_1",
  postId: "media_101",
  keywords: ["LINK", "PRICE"],
  dmMessage: "Hey {username}! Here is the link: https://example.com",
  isActive: true,
  wholeWordMatch: true,
  matchAnyPost: false,
  matchAnyWord: false,
  openingDmEnabled: false,
  openingDmMessage: null,
  openingDmButtonLabel: null,
  linkButtonLabel: null,
  publicReplyEnabled: false,
  publicReplyMessage: null,
  publicReplyMessages: [],
  instagramAccount: {
    id: "ig_account_row_1",
    instagramId: "ig_456",
    accessToken: "encrypted_token_abc",
  },
  workspace: {
    id: "workspace_123",
  },
  trackedLinks: [],
};

const mockJobData = {
  instagramAccountId: "ig_456",
  commentId: "comment_555",
  commentText: "I want the LINK!",
  commenterId: "commenter_999",
  commenterName: "commenter_user",
  mediaId: "media_101",
};

function getProcessor(): (job: {
  name?: string;
  data: typeof mockJobData | Record<string, unknown>;
  id: string;
  attemptsMade: number;
}) => Promise<void> {
  createDMWorker();
  return (global as Record<string, unknown>).__dmWorkerProcessor as (job: {
    name?: string;
    data: typeof mockJobData | Record<string, unknown>;
    id: string;
    attemptsMade: number;
  }) => Promise<void>;
}

function createMockJob(data: Record<string, unknown> = mockJobData) {
  return {
    data,
    id: "job_001",
    attemptsMade: 0,
  };
}

function createMockPostbackJob(
  data: Record<string, unknown> = {
    instagramAccountId: "ig_456",
    userId: "commenter_999",
    payload: "reveal:auto_789",
  }
) {
  return {
    name: "process-postback",
    data,
    id: "postback_job_001",
    attemptsMade: 0,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.postbackDelivery.create.mockReset().mockResolvedValue({});
  mockPrisma.postbackDelivery.delete.mockReset().mockResolvedValue({});

  mockPrisma.automation.findMany.mockResolvedValue([mockAutomation]);
  mockPrisma.automation.findFirst.mockResolvedValue(null);
  mockPrisma.dmLog.findUnique.mockResolvedValue(null);
  mockPrisma.dmLog.create.mockResolvedValue({});
  // Two different lookups share findFirst: the cross-campaign private-reply
  // check (keyed on status SENT) and the postback's name lookup. Only the
  // latter should resolve by default, or every comment would look like a
  // duplicate of an already-answered one.
  mockPrisma.dmLog.findFirst.mockImplementation(
    async (args: { where?: { status?: string } } = {}) =>
      args.where?.status === "SENT" ? null : { commenterName: "commenter_user" }
  );
  mockPrisma.dmLog.upsert.mockResolvedValue({});
  mockPrisma.dmLog.update.mockReset().mockResolvedValue({});
  mockPrisma.dmLog.updateMany.mockReset().mockResolvedValue({ count: 1 });
  mockPrisma.instagramAccount.findUnique.mockResolvedValue({
    workspaceId: "workspace_123",
  });
  mockPrisma.instagramAccount.findMany.mockResolvedValue([]);
  mockPrisma.webhookEvent.create.mockResolvedValue({ id: "webhook_001" });
  mockPrisma.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.operationalEvent.create.mockResolvedValue({});
  mockDecryptToken.mockReturnValue("decrypted_token");
  mockMatchKeywords.mockReturnValue({ matched: true, matchedKeyword: "LINK" });
  mockReserveWorkspaceDMSend.mockResolvedValue({
    allowed: true,
    reserved: true,
    remaining: 100,
    limit: 2000,
    periodStart: usagePeriodStart,
  });
  mockReserveDMSlot.mockResolvedValue({
    allowed: true,
    currentCount: 11,
    remainingDMs: 179,
    shouldRequeue: false,
    requeueDelayMs: 0,
    shouldSkip: false,
    reserved: true,
  });
  mockReleaseDMSlot.mockResolvedValue(0);
  mockReleaseWorkspaceDMReservation.mockResolvedValue({ count: 1 });
  mockSendPrivateReply.mockResolvedValue({
    recipient_id: "commenter_999",
    message_id: "msg_001",
  });
  mockSendPrivateReplyWithLinkButton.mockResolvedValue({
    recipient_id: "commenter_999",
    message_id: "msg_002",
  });
  mockSendPrivateReplyWithButton.mockResolvedValue({
    recipient_id: "commenter_999",
    message_id: "msg_003",
  });
  mockSendDirectMessageWithButton.mockResolvedValue({
    recipient_id: "commenter_999",
    message_id: "msg_004",
  });
  mockSendDirectMessage.mockResolvedValue({
    recipient_id: "commenter_999",
    message_id: "msg_005",
  });
  mockSendDirectMessageWithLinkButton.mockResolvedValue({
    recipient_id: "commenter_999",
    message_id: "msg_006",
  });
  mockGetUserFollowStatus.mockResolvedValue(true);
});

describe("DM Worker — comments left on an ad", () => {
  it("also matches the organic post the ad was created from", async () => {
    const processor = getProcessor();

    // A boosted post: the comment carries the ad's media id, while the
    // campaign is bound to the post the ad was made from. Without the second
    // id in the query the comment matches nothing and is dropped silently.
    await processor(
      createMockJob({
        ...mockJobData,
        mediaId: "ad_media_999",
        originalMediaId: "media_101",
      })
    );

    expect(mockPrisma.automation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { postId: "ad_media_999" },
            { postId: "media_101" },
            { matchAnyPost: true },
          ],
        }),
      })
    );
    expect(mockSendPrivateReply).toHaveBeenCalled();
  });
});

describe("DM Worker — Full Pipeline", () => {
  it("should send a private reply for a matching comment", async () => {
    const processor = getProcessor();

    await processor(createMockJob());

    expect(mockPrisma.automation.findMany).toHaveBeenCalledWith({
      where: {
        OR: [{ postId: "media_101" }, { matchAnyPost: true }],
        isActive: true,
        instagramAccount: { instagramId: "ig_456" },
      },
      include: {
        instagramAccount: true,
        workspace: true,
        trackedLinks: {
          select: {
            slug: true,
            label: true,
            destinationUrl: true,
          },
          // Button order: position first, with createdAt and id only as
          // tie breakers, so tied rows can never come back swapped.
          orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        },
      },
      orderBy: { createdAt: "asc" },
    });
    expect(mockMatchKeywords).toHaveBeenCalledWith(
      "I want the LINK!",
      ["LINK", "PRICE"],
      true
    );
    expect(mockReserveWorkspaceDMSend).toHaveBeenCalledWith("workspace_123");
    expect(mockReserveDMSlot).toHaveBeenCalledWith("ig_456", 0);
    // A successful send keeps its slot; the release path is failure-only.
    expect(mockReleaseDMSlot).not.toHaveBeenCalled();
    expect(mockDecryptToken).toHaveBeenCalledWith("encrypted_token_abc");
    expect(mockSendPrivateReply).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "comment_555",
      "Hey commenter_user! Here is the link: https://example.com"
    );
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith({
      where: {
        automationId_commentId: {
          automationId: "auto_789",
          commentId: "comment_555",
        },
      },
      data: expect.objectContaining({ status: "SENT" }),
    });
  });

  it("should skip when no automations match the media", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    const processor = getProcessor();

    await processor(createMockJob());

    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.upsert).not.toHaveBeenCalled();
  });

  it("should skip when keywords do not match", async () => {
    mockMatchKeywords.mockReturnValue({ matched: false, matchedKeyword: null });
    const processor = getProcessor();

    await processor(createMockJob());

    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("should skip duplicate comments already sent", async () => {
    mockPrisma.dmLog.findUnique.mockResolvedValue({
      id: "existing_log",
      status: "SENT",
    });
    const processor = getProcessor();

    await processor(createMockJob());

    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("should skip when monthly plan limit is reached", async () => {
    mockReserveWorkspaceDMSend.mockResolvedValue({
      allowed: false,
      reserved: false,
      remaining: 0,
      limit: 100,
      periodStart: usagePeriodStart,
    });

    const processor = getProcessor();
    await processor(createMockJob());

    expect(mockReserveDMSlot).not.toHaveBeenCalled();
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SKIPPED_PLAN_LIMIT" }),
      })
    );
  });

  it("should requeue and release monthly usage when rate limited", async () => {
    mockReserveDMSlot.mockResolvedValue({
      allowed: false,
      currentCount: 190,
      remainingDMs: 0,
      shouldRequeue: true,
      requeueDelayMs: 1800000,
      shouldSkip: false,
      reserved: false,
    });

    const processor = getProcessor();
    await processor(createMockJob());

    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledWith(
      "workspace_123",
      usagePeriodStart
    );
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockQueueAdd).toHaveBeenCalledWith(
      "process-comment",
      expect.objectContaining({
        commentId: "comment_555",
        requeueAttempt: 1,
      }),
      expect.objectContaining({
        delay: 1800000,
        jobId: "comment_ig_456_comment_555_retry_1",
      })
    );
  });

  it("should skip with SKIPPED_RATE_LIMIT after max requeue attempts", async () => {
    mockReserveDMSlot.mockResolvedValue({
      allowed: false,
      currentCount: 190,
      remainingDMs: 0,
      shouldRequeue: false,
      requeueDelayMs: 0,
      shouldSkip: true,
      reserved: false,
    });

    const processor = getProcessor();
    await processor(createMockJob());

    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledWith(
      "workspace_123",
      usagePeriodStart
    );
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SKIPPED_RATE_LIMIT" }),
      })
    );
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });

  it("should log FAILED, release usage, and re-throw when private reply sending fails", async () => {
    const error = new RateLimitError("API Error");
    mockSendPrivateReply.mockRejectedValue(error);

    const processor = getProcessor();

    await expect(processor(createMockJob())).rejects.toThrow("API Error");
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledWith(
      "workspace_123",
      usagePeriodStart
    );
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith({
      where: {
        automationId_commentId: {
          automationId: "auto_789",
          commentId: "comment_555",
        },
      },
      data: expect.objectContaining({
        status: "FAILED",
        errorMessage: "API Error",
      }),
    });
  });

  it("should handle missing access token", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        instagramAccount: {
          ...mockAutomation.instagramAccount,
          accessToken: null,
        },
      },
    ]);

    const processor = getProcessor();
    await processor(createMockJob());

    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          status: "FAILED",
          errorMessage: "No Instagram access token available",
        }),
      })
    );
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });

  it("should use 'there' when commenter name is not available", async () => {
    const processor = getProcessor();
    const jobDataWithoutName = {
      instagramAccountId: mockJobData.instagramAccountId,
      commentId: mockJobData.commentId,
      commentText: mockJobData.commentText,
      commenterId: mockJobData.commenterId,
      mediaId: mockJobData.mediaId,
    };

    await processor(createMockJob(jobDataWithoutName as typeof mockJobData));

    expect(mockSendPrivateReply).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "comment_555",
      "Hey there! Here is the link: https://example.com"
    );
  });

  it("should deliver tracked links as web_url buttons (one or two)", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        dmMessage: "Hey {username}! Here is the offer: {link}",
        linkButtonLabel: "Get offer",
        trackedLinks: [
          {
            slug: "abc123",
            label: "Primary campaign link",
            destinationUrl: "https://example.com",
          },
          {
            slug: "def456",
            label: "Book a call",
            destinationUrl: "https://example.com/book",
          },
        ],
      },
    ]);

    const processor = getProcessor();
    await processor(createMockJob());

    // Primary button title comes from linkButtonLabel; the second from its
    // own stored label. Both point at their tracked /r/<slug> URLs, tagged
    // with the commenter's recipient token.
    const token = hashRecipientId(mockJobData.commenterId);
    expect(mockSendPrivateReplyWithLinkButton).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "comment_555",
      "Hey commenter_user! Here is the offer:",
      [
        { title: "Get offer", url: `http://localhost:3000/r/abc123?r=${token}` },
        { title: "Book a call", url: `http://localhost:3000/r/def456?r=${token}` },
      ]
    );
  });

  it("should send a follow-gate prompt when a non-follower comments", async () => {
    mockGetUserFollowStatus.mockResolvedValue(false); // not following yet
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        requireFollow: true,
        followPromptMessage: "Follow me first {username}, then tap 👇",
        followPromptButtonLabel: "I'm following ✅",
        trackedLinks: [
          {
            slug: "abc123",
            label: "Primary campaign link",
            destinationUrl: "https://example.com",
          },
        ],
      },
    ]);

    const processor = getProcessor();
    await processor(createMockJob());

    // The follow prompt goes out with a `followcheck:` postback button; the
    // link is NOT delivered yet.
    expect(mockSendPrivateReplyWithButton).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "comment_555",
      "Follow me first commenter_user, then tap 👇",
      "I'm following ✅",
      "followcheck:auto_789"
    );
    expect(mockSendPrivateReplyWithLinkButton).not.toHaveBeenCalled();
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });

  it("should skip the prompt and send the link when the commenter already follows", async () => {
    mockGetUserFollowStatus.mockResolvedValue(true); // already following
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        requireFollow: true,
        followPromptMessage: "Follow me first, then tap 👇",
        followPromptButtonLabel: "I'm following ✅",
        dmMessage: "Hey {username}! Here is the offer: {link}",
        linkButtonLabel: "Get offer",
        trackedLinks: [
          {
            slug: "abc123",
            label: "Primary campaign link",
            destinationUrl: "https://example.com",
          },
        ],
      },
    ]);

    const processor = getProcessor();
    await processor(createMockJob());

    // Confirmed follower: no prompt, link delivered right away.
    expect(mockSendPrivateReplyWithButton).not.toHaveBeenCalled();
    expect(mockSendPrivateReplyWithLinkButton).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "comment_555",
      "Hey commenter_user! Here is the offer:",
      [
        {
          title: "Get offer",
          url: `http://localhost:3000/r/abc123?r=${hashRecipientId(mockJobData.commenterId)}`,
        },
      ]
    );
  });

  it("should send the opening DM first (routing to the follow check) when both opening DM and follow-gate are on", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        openingDmEnabled: true,
        openingDmMessage: "Hey {username}, welcome!",
        openingDmButtonLabel: "Get the link",
        requireFollow: true,
        followPromptButtonLabel: "I'm following ✅",
        trackedLinks: [
          {
            slug: "abc123",
            label: "Primary campaign link",
            destinationUrl: "https://example.com",
          },
        ],
      },
    ]);

    const processor = getProcessor();
    await processor(createMockJob());

    // Opening DM goes out first; its button routes into the follow check.
    expect(mockSendPrivateReplyWithButton).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "comment_555",
      "Hey commenter_user, welcome!",
      "Get the link",
      "followcheck:auto_789:open"
    );
    // Follow status is verified on the tap, not at comment time.
    expect(mockGetUserFollowStatus).not.toHaveBeenCalled();
    expect(mockSendPrivateReplyWithLinkButton).not.toHaveBeenCalled();
  });

  it("should deliver the next DM from a read fallback when no button tap has sent it yet", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      trackedLinks: [],
    });

    const processor = getProcessor();
    await processor(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "reveal:auto_789",
        fallback: true,
      })
    );

    expect(mockPrisma.dmLog.findUnique).toHaveBeenCalledWith({
      where: {
        automationId_commentId: {
          automationId: "auto_789",
          commentId: "reveal:commenter_999",
        },
      },
    });
    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "commenter_999",
      "Hey commenter_user! Here is the link: https://example.com"
    );
  });

  it("should not deliver a read fallback when the button tap already sent the reveal", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      trackedLinks: [],
    });
    mockPrisma.dmLog.findUnique.mockResolvedValue({
      id: "existing_reveal",
      status: "SENT",
    });

    const processor = getProcessor();
    await processor(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "reveal:auto_789",
        fallback: true,
      })
    );

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("should not let a read fallback bypass the follow gate", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      requireFollow: true,
      trackedLinks: [],
    });
    mockGetUserFollowStatus.mockResolvedValue(false); // still not following

    const processor = getProcessor();
    await processor(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "reveal:auto_789",
        fallback: true,
      })
    );

    // Non-follower on a read fallback: no link, and no re-prompt spam either.
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("should not let a read fallback through when follow status is unverifiable", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      requireFollow: true,
      trackedLinks: [],
    });
    // Instagram answers "User consent is required" until the person taps a
    // button, which is exactly the case of someone who only read the DM.
    mockGetUserFollowStatus.mockResolvedValue(null);

    const processor = getProcessor();
    await processor(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "reveal:auto_789",
        fallback: true,
      })
    );

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
  });

  it("should deliver a follow-gated read fallback once the user follows", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      requireFollow: true,
      trackedLinks: [],
    });
    mockGetUserFollowStatus.mockResolvedValue(true);

    const processor = getProcessor();
    await processor(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "reveal:auto_789",
        fallback: true,
      })
    );

    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "commenter_999",
      "Hey commenter_user! Here is the link: https://example.com"
    );
  });

  it("should not log a failure when a read fallback hits a closed messaging window", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      trackedLinks: [],
    });
    mockSendDirectMessage.mockRejectedValue(
      new MetaApiError(10, undefined, undefined, "This message is sent outside of allowed window.")
    );

    const processor = getProcessor();
    // The window cannot reopen on its own, so this must not throw (no retries)
    // and must not leave a FAILED row the user can do nothing about.
    await expect(
      processor(
        createMockPostbackJob({
          instagramAccountId: "ig_456",
          userId: "commenter_999",
          payload: "reveal:auto_789",
          fallback: true,
        })
      )
    ).resolves.toBeUndefined();

    expect(mockPrisma.dmLog.upsert).not.toHaveBeenCalled();
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalled();
  });

  it("should still log a failure for a real button tap that fails", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([]);
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      trackedLinks: [],
    });
    mockSendDirectMessage.mockRejectedValue(new Error("boom"));

    const processor = getProcessor();
    await expect(
      processor(
        createMockPostbackJob({
          instagramAccountId: "ig_456",
          userId: "commenter_999",
          payload: "reveal:auto_789",
        })
      )
    ).rejects.toThrow("boom");

    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ status: "FAILED" }),
      })
    );
  });
});

describe("DM Worker — one private reply per comment", () => {
  it("should skip a campaign when another already used the comment's private reply", async () => {
    mockPrisma.dmLog.findFirst.mockImplementation(
      async (args: { where?: { status?: string } } = {}) =>
        args.where?.status === "SENT"
          ? { automation: { name: "openreply 1" } }
          : { commenterName: "commenter_user" }
    );

    const processor = getProcessor();
    await processor(createMockJob());

    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "SKIPPED_DEDUP",
          errorMessage: expect.stringContaining("openreply 1"),
        }),
      })
    );
  });

  it("should not fall back to a plain-text private reply when the window is the problem", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        trackedLinks: [
          {
            slug: "abc123",
            label: null,
            destinationUrl: "https://example.com",
          },
        ],
      },
    ]);
    mockSendPrivateReplyWithLinkButton.mockRejectedValue(
      new MetaApiError(100, undefined, undefined, "The comment is invalid for a private reply")
    );

    const processor = getProcessor();
    await expect(processor(createMockJob())).rejects.toThrow(
      "The comment is invalid for a private reply"
    );

    // The reserved rate slot must be handed back when the send fails, so a
    // comment that never delivered a DM does not burn slots on each retry.
    expect(mockReleaseDMSlot).toHaveBeenCalledWith("ig_456");

    // A text retry on the same comment would fail identically and overwrite the
    // real reason, so it must not be attempted.
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errorMessage: expect.stringContaining("The comment is invalid for a private reply"),
        }),
      })
    );
  });

  it("should still fall back to plain text when the button template itself is rejected", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        trackedLinks: [
          {
            slug: "abc123",
            label: null,
            destinationUrl: "https://example.com",
          },
        ],
      },
    ]);
    mockSendPrivateReplyWithLinkButton.mockRejectedValue(
      new MetaApiError(100, undefined, undefined, "Unsupported message template")
    );

    const processor = getProcessor();
    await processor(createMockJob());

    expect(mockSendPrivateReply).toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SENT" }),
      })
    );
  });
});

describe("DM Worker — DM keyword trigger", () => {
  const dmTriggerAutomation = {
    ...mockAutomation,
    dmTriggerEnabled: true,
    requireFollow: false,
    followPromptMessage: null,
    followPromptButtonLabel: null,
  };

  function createMockMessageJob(data: Record<string, unknown> = {}) {
    return {
      name: "process-message",
      data: {
        instagramAccountId: "ig_456",
        messageId: "mid_abc",
        messageText: "can I get the LINK?",
        senderId: "commenter_999",
        ...data,
      },
      id: "message_job_001",
      attemptsMade: 0,
    };
  }

  beforeEach(() => {
    mockPrisma.automation.findMany.mockResolvedValue([dmTriggerAutomation]);
  });

  it("should reply to a DM whose text matches the campaign keywords", async () => {
    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockPrisma.automation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          dmTriggerEnabled: true,
          isActive: true,
        }),
      })
    );
    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "commenter_999",
      "Hey commenter_user! Here is the link: https://example.com"
    );
    // Never a private reply — there is no comment to reply to.
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });

  it("should not reply when the DM text matches no keyword", async () => {
    mockMatchKeywords.mockReturnValue({ matched: false, matchedKeyword: null });

    const processor = getProcessor();
    await processor(createMockMessageJob({ messageText: "hello there" }));

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
  });

  it("should log the reply against the inbound message id for dedup", async () => {
    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          automationId_commentId: {
            automationId: "auto_789",
            commentId: "dm:mid_abc",
          },
        },
        create: expect.objectContaining({
          commenterId: "commenter_999",
          commentText: "can I get the LINK?",
          matchedKeyword: "LINK",
          status: "SENT",
        }),
      })
    );
  });

  it("should not re-send when this message was already answered", async () => {
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "SENT" });

    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("should send the link as buttons when the campaign has tracked links", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...dmTriggerAutomation,
        linkButtonLabel: "Get it",
        trackedLinks: [
          {
            slug: "abc123",
            label: "Get it",
            destinationUrl: "https://example.com/offer",
          },
        ],
      },
    ]);

    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalled();
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("should send the follow prompt instead of the link to a non-follower", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      { ...dmTriggerAutomation, requireFollow: true },
    ]);
    mockGetUserFollowStatus.mockResolvedValue(false);

    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockSendDirectMessageWithButton).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "commenter_999",
      expect.any(String),
      "I'm following ✅",
      "followcheck:auto_789"
    );
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  // First contact, so the gate is fail-closed like processComment: an
  // unverifiable status must not hand out the link.
  it("should send the follow prompt when follow status cannot be verified", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([
      { ...dmTriggerAutomation, requireFollow: true },
    ]);
    mockGetUserFollowStatus.mockResolvedValue(null);

    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockSendDirectMessageWithButton).toHaveBeenCalled();
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("should skip and log when the workspace is over its monthly limit", async () => {
    mockReserveWorkspaceDMSend.mockResolvedValue({
      allowed: false,
      reserved: false,
      remaining: 0,
      limit: 2000,
      periodStart: usagePeriodStart,
    });

    const processor = getProcessor();
    await processor(createMockMessageJob());

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: "SKIPPED_PLAN_LIMIT" }),
      })
    );
  });

  it("should release the usage reservation and rethrow an explicit send rejection", async () => {
    const rejection = new MetaApiError(551, undefined, undefined, "Recipient unavailable");
    mockSendDirectMessage.mockRejectedValue(rejection);

    const processor = getProcessor();
    await expect(processor(createMockMessageJob())).rejects.toBe(rejection);

    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledWith(
      "workspace_123",
      usagePeriodStart
    );
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: false }),
      })
    );
  });
  it("retains the usage reservation and deduplicates a DM trigger after an unconfirmed transport outcome", async () => {
    mockSendDirectMessage.mockRejectedValueOnce(classifySendError(new Error("Connection reset after send")));
    const processor = getProcessor();
    await expect(processor(createMockMessageJob())).rejects.toMatchObject({ name: "UnrecoverableError", message: expect.stringContaining("Connection reset after send") });
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: true }),
      update: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: true }),
    }));
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "FAILED", dmDeliveryUnconfirmed: true });
    await processor({ ...createMockMessageJob(), id: "redelivered_message_job", attemptsMade: 1 });
    expect(mockSendDirectMessage).toHaveBeenCalledOnce(); expect(mockReserveWorkspaceDMSend).toHaveBeenCalledOnce();
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
  });
});

describe("Story reply webhook pipeline", () => {
  const configuredStoryId = "4028147829863364233";
  const storyAutomation = {
    ...mockAutomation,
    instagramAccount: { ...mockAutomation.instagramAccount, provider: "META" },
    postId: configuredStoryId,
    postUrl: `https://www.instagram.com/stories/luispagodinsta/${configuredStoryId}`,
    dmTriggerEnabled: true,
    updatedAt: new Date("2026-11-29T12:00:00Z"),
    requireFollow: false,
    followPromptMessage: null,
    followPromptButtonLabel: null,
  };

  async function deliverStoryReply(storyId?: string) {
    const payload = {
      object: "instagram",
      entry: [
        {
          id: "ig_456",
          time: 1_783_900_000,
          messaging: [
            {
              sender: { id: "commenter_999" },
              recipient: { id: "ig_456" },
              message: {
                mid: `mid_${storyId ?? "missing"}`,
                text: "EU QUERO",
                ...(storyId ? { reply_to: { story: { id: storyId } } } : {}),
              },
            },
          ],
        },
      ],
    };

    await processInstagramWebhook({ payload, provider: "META" });
    const queuedJob = mockQueueAdd.mock.calls.find(
      ([name]) => name === "process-message"
    );
    expect(queuedJob).toBeDefined();

    const processor = getProcessor();
    await processor({
      name: "process-message",
      data: queuedJob![1],
      id: "message_job_001",
      attemptsMade: 0,
    });

    return queuedJob![1] as { storyId?: string };
  }

  beforeEach(() => {
    mockPrisma.instagramAccount.findMany.mockResolvedValue([
      {
        id: "ig_account_row_1",
        instagramId: "ig_456",
        workspaceId: "workspace_123",
      },
    ]);
    mockPrisma.automation.findMany.mockResolvedValue([storyAutomation]);
    mockGetActiveInstagramStories.mockResolvedValue([]);
    mockMatchKeywords.mockReturnValue({
      matched: true,
      matchedKeyword: "EU QUERO",
    });
  });

  it("queues the Story id and sends exactly one DM for the configured Story", async () => {
    const queuedData = await deliverStoryReply(configuredStoryId);

    expect(queuedData.storyId).toBe(configuredStoryId);
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(1);
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: "SENT" }),
      })
    );
  });
  it("matches a Graph media ID in a Story webhook against the owned permalink", async () => {
    const graphId = "17800000000000001";
    mockGetActiveInstagramStories.mockResolvedValue([{ id: graphId, permalink: storyAutomation.postUrl }]);
    await deliverStoryReply(graphId);
    expect(mockSendDirectMessage).toHaveBeenCalledOnce();
  });

  it("fails the job for a Graph lookup error and retries without a false Story send", async () => {
    const graphId = "17800000000000002";
    mockGetActiveInstagramStories.mockRejectedValueOnce(new Error("Provider details"));
    await expect(deliverStoryReply(graphId)).rejects.toThrow("Unable to resolve the Instagram Story from owned media");
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    mockQueueAdd.mockClear();
    mockGetActiveInstagramStories.mockResolvedValue([{ id: graphId, permalink: storyAutomation.postUrl }]);
    await deliverStoryReply(graphId);
    expect(mockSendDirectMessage).toHaveBeenCalledOnce();
  });

  it.each([
    ["12:01:00", 1],
    ["11:59:00", 0],
  ])("processes a recovered Story only for the configured Story after activation (%s)", async (time, sends) => {
    mockPrisma.automation.findMany.mockResolvedValue([
      { ...mockAutomation, id: "legacy", dmTriggerEnabled: true, postUrl: null },
      storyAutomation,
    ]);
    await getProcessor()({
      name: "process-message",
      id: "story_recovery",
      attemptsMade: 0,
      data: {
        instagramAccountId: "ig_456", accountConnectionId: "ig_account_row_1",
        messageId: "mid_recovered", messageText: "Oi", senderId: "commenter_999",
        storyId: configuredStoryId, messageSentAt: Date.parse(`2026-11-29T${time}Z`),
        recoveredFromConversation: true,
      },
    });
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(sends);
    if (sends) expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ automationId: storyAutomation.id, status: "SENT" }),
    }));
  });

  it("retains usage and does not resend a Story reply with an unconfirmed transport outcome", async () => {
    mockSendDirectMessage.mockRejectedValueOnce(classifySendError(new Error("Connection reset after Story reply send")));
    await expect(deliverStoryReply(configuredStoryId)).rejects.toMatchObject({ name: "UnrecoverableError" });
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: true }),
      update: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: true }),
    }));
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "FAILED", dmDeliveryUnconfirmed: true });
    await deliverStoryReply(configuredStoryId);
    expect(mockSendDirectMessage).toHaveBeenCalledOnce(); expect(mockReserveWorkspaceDMSend).toHaveBeenCalledOnce();
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
  });
  it("still releases Story usage when Meta definitively rejects the reply", async () => {
    const rejection = new MetaApiError(551, undefined, undefined, "Story recipient unavailable");
    mockSendDirectMessage.mockRejectedValueOnce(rejection);
    await expect(deliverStoryReply(configuredStoryId)).rejects.toBe(rejection);
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledExactlyOnceWith("workspace_123", usagePeriodStart);
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: false }) }));
  });

  it.each([
    ["a different Story", "9999999999999999999"],
    ["no Story context", undefined],
  ])("does not send a DM for %s", async (_case, storyId) => {
    const queuedData = await deliverStoryReply(storyId);

    expect(queuedData.storyId).toBe(storyId);
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.upsert).not.toHaveBeenCalled();
  });
});

describe("Zernio worker routing", () => {
  it("fails open on unknown follow status and sends once through the selected provider", async () => {
    mockPrisma.zernioConnection.findUnique.mockResolvedValue({
      apiKey: "encrypted_key",
    });
    mockPrisma.automation.findMany.mockResolvedValue([
      {
        ...mockAutomation,
        requireFollow: true,
        instagramAccount: {
          ...mockAutomation.instagramAccount,
          provider: "ZERNIO",
          workspaceId: "workspace_123",
          zernioAccountId: "zernio_selected",
          accessToken: "",
        },
      },
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            isFollower: null,
            unavailableReason: "consent_required",
          })
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: "sent" }))
      );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await getProcessor()(createMockJob());
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[1][0]).toContain(
        "/inbox/comments/media_101/comment_555/private-reply"
      );
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).accountId).toBe(
        "zernio_selected"
      );
      expect(mockSendPrivateReply).not.toHaveBeenCalled();
      expect(mockSendPrivateReplyWithButton).not.toHaveBeenCalled();
      expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "SENT" }),
        })
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("stops BullMQ retries after an ambiguous Zernio direct-message outcome", async () => {
  mockPrisma.zernioConnection.findUnique.mockResolvedValue({
    apiKey: "encrypted",
  });
  mockPrisma.automation.findFirst.mockResolvedValue({
    ...mockAutomation,
    instagramAccount: {
      ...mockAutomation.instagramAccount,
      provider: "ZERNIO",
      workspaceId: "workspace_123",
      zernioAccountId: "remote",
      accessToken: "",
    },
  });
  const fetchMock = vi.fn().mockRejectedValue(new Error("connection reset"));
  vi.stubGlobal("fetch", fetchMock);
  try {
    await expect(getProcessor()(createMockPostbackJob())).rejects.toMatchObject(
      {
        name: "UnrecoverableError",
        message: expect.stringContaining("Inspect the Instagram inbox"),
      }
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('binds queued comments to the local connection that received them', async () => {
  mockPrisma.automation.findMany.mockResolvedValue([]);
  const job = createMockJob();
  Object.assign(job.data, { accountConnectionId: 'original-connection' });
  await getProcessor()(job);
  expect(mockPrisma.automation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ instagramAccountId: 'original-connection' }) }));
});

it('never automatically resends a private reply with an unconfirmed delivery', async () => {
  mockPrisma.dmLog.findUnique.mockResolvedValue({ status: 'FAILED', dmDeliveryUnconfirmed: true, publicReplySentAt: null });
  await getProcessor()(createMockJob());
  expect(mockSendPrivateReply).not.toHaveBeenCalled();
  expect(mockSendPrivateReplyWithButton).not.toHaveBeenCalled();
  expect(mockPrisma.dmLog.update).not.toHaveBeenCalled();
});

it('keeps an unconfirmed public reply untouched after the DM was delivered', async () => {
  mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, publicReplyEnabled: true, publicReplyMessage: 'Thanks!', publicReplyMessages: [] }]);
  mockPrisma.dmLog.findUnique.mockResolvedValue({ status: 'SENT', publicReplyDeliveryUnconfirmed: true, publicReplySentAt: null });
  await getProcessor()(createMockJob());
  expect(mockPrisma.dmLog.update).not.toHaveBeenCalled();
});

describe("durable Zernio postback delivery", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    const claims = new Set<string>();
    mockPrisma.postbackDelivery.create.mockImplementation(
      async ({ data }: { data: { id: string } }) => {
        if (claims.has(data.id)) throw { code: "P2002" };
        claims.add(data.id);
        return data;
      },
    );
    mockPrisma.postbackDelivery.delete.mockImplementation(
      async ({ where }: { where: { id: string } }) => {
        claims.delete(where.id);
      },
    );
    mockPrisma.zernioConnection.findUnique.mockResolvedValue({
      apiKey: "encrypted",
    });
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      instagramAccount: {
        ...mockAutomation.instagramAccount,
        provider: "ZERNIO",
        workspaceId: "workspace_123",
        zernioAccountId: "remote",
        accessToken: "",
      },
    });
    fetchMock = vi.fn();
  });

  function tap(mid: string) {
    return createMockPostbackJob({
      instagramAccountId: "ig_456",
      userId: "commenter_999",
      payload: "reveal:auto_789",
      mid,
    });
  }

  it("retains an uncertain tap across a newer successful tap and queue eviction", async () => {
    fetchMock
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ data: { messageId: "new-tap" } })),
      )
      .mockRejectedValueOnce(new Error("connection reset"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const process = getProcessor();
      await expect(process(tap("old"))).rejects.toMatchObject({
        name: "UnrecoverableError",
      });
      await process(tap("new"));
      await process({ ...tap("old"), id: "redelivery-job" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("deduplicates successful old taps while permitting each distinct new mid", async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ data: { messageId: "sent" } })),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const process = getProcessor();
      await process(tap("first"));
      await process(tap("second"));
      await process({ ...tap("first"), id: "after-retention" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("releases a claim on a confirmed rejection so the same tap can retry", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { messageId: "sent" } })),
      );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const process = getProcessor();
      await expect(process(tap("retry"))).rejects.toThrow();
      await process(tap("retry"));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockPrisma.postbackDelivery.delete).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("claims concurrent deliveries of the same tap before either can send twice", async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ data: { messageId: "sent" } })),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const process = getProcessor();
      await Promise.all([
        process(tap("concurrent")),
        process({ ...tap("concurrent"), id: "other-job" }),
      ]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("deduplicates follow-gate prompts as well as reveal messages", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...mockAutomation,
      requireFollow: true,
      instagramAccount: {
        ...mockAutomation.instagramAccount,
        provider: "ZERNIO",
        workspaceId: "workspace_123",
        zernioAccountId: "remote",
        accessToken: "",
      },
    });
    fetchMock.mockImplementation(
      async (_url: string, init: { method: string }) =>
        new Response(
          JSON.stringify(
            init.method === "GET"
              ? { isFollower: false }
              : { data: { messageId: "prompt" } },
          ),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const process = getProcessor();
      const followTap = tap("follow");
      // The prompt goes out on the last delayed re-check — an earlier false
      // only queues the next one — so exercise that pass: that is where the
      // prompt is sent, and where a redelivery must not send it a second time.
      followTap.data = {
        ...followTap.data,
        payload: "followcheck:auto_789",
        followRecheck: true,
        followRecheckAttempt: 2,
      };
      await process(followTap);
      await process({ ...followTap, id: "redelivery" });
      expect(
        fetchMock.mock.calls.filter(([, init]) => init.method === "POST"),
      ).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("DM Worker — follow-gate re-check", () => {
  const gated = { ...mockAutomation, requireFollow: true, trackedLinks: [] };

  it.each([false, null])("prompts immediately on the first legacy reveal tap without a follow claim (%s)", async follows => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(follows);

    await getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "reveal:auto_789",
    }));

    expect(mockSendDirectMessageWithButton).toHaveBeenCalledWith(
      "decrypted_token", "ig_456", "commenter_999", expect.any(String), expect.any(String), "followcheck:auto_789");
    expect(mockQueueAdd).not.toHaveBeenCalled();
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
    expect(mockPrisma.operationalEvent.create).not.toHaveBeenCalled();
  });

  it.each([false, null])("does not let an older reveal button bypass the current follow requirement (%s)", async follows => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(follows);

    await getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999",
      payload: "reveal:auto_789", followRecheckAttempt: 2,
    }));

    expect(mockGetUserFollowStatus).toHaveBeenCalledWith("decrypted_token", "commenter_999");
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledTimes(1);
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("rechecks an unverifiable follow without delivering the link or spending reveal quota", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(null);

    await getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789",
    }));

    expect(mockQueueAdd).toHaveBeenCalledWith("process-postback",
      expect.objectContaining({ followRecheckAttempt: 1 }), expect.objectContaining({ delay: 20_000 }));
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("keeps the retry button available after an unverifiable final check, without claiming a confirmed rejection", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(null);

    await getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999",
      payload: "followcheck:auto_789", followRecheckAttempt: 2,
    }));

    expect(mockSendDirectMessageWithButton).toHaveBeenCalledWith(
      "decrypted_token", "ig_456", "commenter_999", expect.any(String), expect.any(String), "followcheck:auto_789");
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(mockQueueAdd).not.toHaveBeenCalled();
    expect(mockPrisma.operationalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ message: "Follow gate could not verify a button tap" }),
    }));
  });

  it("delivers only after a later check positively confirms the follow", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValueOnce(null).mockResolvedValueOnce(true);
    const processor = getProcessor();
    const tap = { instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789" };

    await processor(createMockPostbackJob(tap));
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    await processor(createMockPostbackJob({ ...tap, followRecheckAttempt: 1 }));

    expect(mockSendDirectMessage).toHaveBeenCalledTimes(1);
    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      "decrypted_token", "ig_456", "commenter_999", "Hey commenter_user! Here is the link: https://example.com");
    expect(mockReserveWorkspaceDMSend).toHaveBeenCalledTimes(1);
  });

  it("sends the follow prompt on an unverifiable opening tap instead of revealing the link", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(null);

    await getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open",
    }));

    expect(mockSendDirectMessageWithButton).toHaveBeenCalledTimes(1);
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockQueueAdd).not.toHaveBeenCalled();
  });

  it("activates the fast scan for the account after Meta accepts a follow prompt", async () => {
    const processor = getProcessor();
    const set = vi.fn().mockResolvedValue("OK");
    vi.mocked(getRedisConnection).mockReturnValueOnce({ set } as never);
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);

    await processor(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open",
    }));

    expect(set).toHaveBeenCalledWith("button_tap_recent_prompt:ig_account_row_1", "1", "EX", 600);
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("allows a follow-prompt retry after Meta explicitly rate limits the send", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);
    mockSendDirectMessageWithButton.mockRejectedValueOnce(new RateLimitError("provider details"));
    const processor = getProcessor();
    const tap = { instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open" };

    await expect(processor(createMockPostbackJob(tap))).rejects.toMatchObject({
      name: "Error", message: "FOLLOW_PROMPT_RATE_LIMITED",
    });
    expect(mockPrisma.postbackDelivery.delete).toHaveBeenCalledOnce();
    await processor(createMockPostbackJob(tap));
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledTimes(2);
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("reports an unconfirmed follow prompt without releasing the send claim", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);
    mockSendDirectMessageWithButton.mockRejectedValueOnce(new Error("provider details"));

    await expect(getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open",
    }))).rejects.toMatchObject({ name: "UnrecoverableError", message: "FOLLOW_PROMPT_DELIVERY_UNCONFIRMED" });
    expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("sends one follow prompt when two ingress paths deliver the same message after queue eviction", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);
    mockPrisma.postbackDelivery.create
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce({ code: "P2002" });
    const processor = getProcessor();
    const tap = { instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open", mid: "same_mid" };

    await processor({ ...createMockPostbackJob(tap), id: "reconciled_job" });
    await processor({ ...createMockPostbackJob(tap), id: "webhook_job" });
    expect(mockPrisma.postbackDelivery.create.mock.calls[0][0]).toEqual(mockPrisma.postbackDelivery.create.mock.calls[1][0]);
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledOnce();
    expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
  });

  it("deduplicates matching Meta taps with different message IDs and adjacent timestamps", async () => {
    const metaGated = { ...gated, instagramAccount: { ...gated.instagramAccount, provider: "META" } };
    mockPrisma.automation.findFirst.mockResolvedValue(metaGated);
    mockGetUserFollowStatus.mockResolvedValue(false);
    const ids = new Set<string>();
    mockPrisma.postbackDelivery.createMany.mockImplementation(async ({ data }: { data: { id: string }[] }) => {
      if (data.some(({ id }) => ids.has(id))) throw { code: "P2002" };
      for (const { id } of data) ids.add(id);
    });
    const processor = getProcessor();
    const tap = { instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open" };
    await processor(createMockPostbackJob({ ...tap, mid: "from_conversation", tapTimeSeconds: 1795560000 }));
    await processor(createMockPostbackJob({ ...tap, mid: "from_webhook", tapTimeSeconds: 1795560001 }));
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledOnce();
    expect(ids.size).toBe(4);

    await processor(createMockPostbackJob({ ...tap, mid: "new_tap", tapTimeSeconds: 1795560005 }));
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledTimes(2);
  });

  it("releases every alias on a confirmed send rejection", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...gated, instagramAccount: { ...gated.instagramAccount, provider: "META" },
    });
    mockGetUserFollowStatus.mockResolvedValue(false);
    mockPrisma.postbackDelivery.createMany.mockResolvedValueOnce({ count: 4 });
    mockSendDirectMessageWithButton.mockRejectedValueOnce(new RateLimitError("provider details"));
    await expect(getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open",
      mid: "timestamped", tapTimeSeconds: 1795560000,
    }))).rejects.toThrow("FOLLOW_PROMPT_RATE_LIMITED");
    const data = mockPrisma.postbackDelivery.createMany.mock.calls[0][0].data as { id: string }[];
    expect(data).toHaveLength(4);
    expect(mockPrisma.postbackDelivery.deleteMany).toHaveBeenCalledWith({ where: { id: { in: data.map(({ id }) => id) } } });
  });

  it("retries a failed claim write before making a provider call", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);
    mockPrisma.postbackDelivery.create.mockRejectedValueOnce(new Error("database unavailable"));

    await expect(getProcessor()(createMockPostbackJob({
      instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open",
    }))).rejects.toMatchObject({ name: "Error", message: "FOLLOW_PROMPT_PROCESSING_FAILED" });
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
    expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
  });

  it("re-checks a first false follow later instead of rejecting the tap", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);

    await getProcessor()(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "followcheck:auto_789",
      })
    );

    // Nothing is sent yet: a brand-new follow may simply not have registered.
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockQueueAdd).toHaveBeenCalledWith(
      "process-postback",
      expect.objectContaining({ followRecheck: true, userId: "commenter_999" }),
      expect.objectContaining({ delay: expect.any(Number) })
    );
  });

  it("prompts and records the rejection when the last re-check still finds no follow", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);

    await getProcessor()(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "followcheck:auto_789",
        followRecheck: true,
        followRecheckAttempt: 2,
      })
    );

    expect(mockSendDirectMessageWithButton).toHaveBeenCalledTimes(1);
    expect(mockPrisma.operationalEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          message: "Follow gate rejected a button tap",
        }),
      })
    );
    // A re-check never queues another re-check.
    expect(mockQueueAdd).not.toHaveBeenCalled();
  });

  it("buckets the re-check id by time so a later tap is not blocked by an old job", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);

    await getProcessor()(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "followcheck:auto_789",
      })
    );

    const [, , opts] = mockQueueAdd.mock.calls[0];
    // A fixed per-user id would collide with the retained completed job of an
    // earlier re-check and be dropped silently by BullMQ.
    expect(opts.jobId).toMatch(/^postback_recheck_auto_789_commenter_999_1_\d+$/);
  });

  it("checks twice: soon after the tap, then again before giving up", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);
    const tap = {
      instagramAccountId: "ig_456",
      userId: "commenter_999",
      payload: "followcheck:auto_789",
    };

    await getProcessor()(createMockPostbackJob(tap));
    expect(mockQueueAdd).toHaveBeenLastCalledWith(
      "process-postback",
      expect.objectContaining({ followRecheckAttempt: 1 }),
      expect.objectContaining({ delay: 20_000 })
    );

    await getProcessor()(
      createMockPostbackJob({ ...tap, followRecheck: true, followRecheckAttempt: 1 })
    );
    expect(mockQueueAdd).toHaveBeenLastCalledWith(
      "process-postback",
      expect.objectContaining({ followRecheckAttempt: 2 }),
      expect.objectContaining({ delay: 40_000 })
    );
    // Neither pass has given up yet, so neither re-sends the prompt.
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
  });

  it("treats a re-check queued before counting existed as the first one done", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);

    await getProcessor()(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "followcheck:auto_789",
        followRecheck: true,
      })
    );

    expect(mockQueueAdd).toHaveBeenCalledWith(
      "process-postback",
      expect.objectContaining({ followRecheckAttempt: 2 }),
      expect.anything()
    );
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
  });

  it("prompts a non-follower right away when the tap came from the opening DM", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);

    await getProcessor()(
      createMockPostbackJob({
        instagramAccountId: "ig_456",
        userId: "commenter_999",
        payload: "followcheck:auto_789:open",
      })
    );

    // Tapping the opening DM is not a claim to follow, so there is nothing to
    // wait for: the follow prompt goes out now, not after the re-check delay.
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "commenter_999",
      expect.any(String),
      expect.any(String),
      "followcheck:auto_789"
    );
    expect(mockQueueAdd).not.toHaveBeenCalled();
    // Nor is it a rejection: they were never told to follow before this.
    expect(mockPrisma.operationalEvent.create).not.toHaveBeenCalled();
  });
});

describe("DM Worker — follow re-check acknowledgement", () => {
  const gated = { ...mockAutomation, requireFollow: true, trackedLinks: [] };
  const tap = {
    instagramAccountId: "ig_456",
    userId: "commenter_999",
    payload: "followcheck:auto_789",
  };
  const mockRedisSet = vi.fn();

  beforeEach(() => {
    process.env.FOLLOW_RECHECK_ACK_MESSAGE = "Dame unos segundos que lo verifico";
    mockRedisSet.mockReset().mockResolvedValue("OK");
    vi.mocked(getRedisConnection).mockReturnValue({ set: mockRedisSet } as never);
    mockPrisma.automation.findFirst.mockResolvedValue(gated);
    mockGetUserFollowStatus.mockResolvedValue(false);
  });

  afterEach(() => {
    delete process.env.FOLLOW_RECHECK_ACK_MESSAGE;
  });

  it("answers a not-yet-visible follow right away instead of leaving the chat silent", async () => {
    await getProcessor()(createMockPostbackJob(tap));

    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      "decrypted_token",
      "ig_456",
      "commenter_999",
      "Dame unos segundos que lo verifico"
    );
    // The re-check is still what decides; the acknowledgement only fills the wait.
    expect(mockQueueAdd).toHaveBeenCalledWith(
      "process-postback",
      expect.objectContaining({ followRecheckAttempt: 1 }),
      expect.anything()
    );
  });

  it("acknowledges a burst of taps only once", async () => {
    mockRedisSet.mockResolvedValueOnce("OK").mockResolvedValueOnce(null);

    await getProcessor()(createMockPostbackJob(tap));
    await getProcessor()(createMockPostbackJob(tap));

    expect(mockSendDirectMessage).toHaveBeenCalledTimes(1);
  });

  it("does not acknowledge again on the re-check passes", async () => {
    await getProcessor()(
      createMockPostbackJob({ ...tap, followRecheck: true, followRecheckAttempt: 1 })
    );

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("still re-checks when the acknowledgement cannot be sent", async () => {
    mockSendDirectMessage.mockRejectedValueOnce(new Error("boom"));

    await expect(getProcessor()(createMockPostbackJob(tap))).resolves.toBeUndefined();
    expect(mockQueueAdd).toHaveBeenCalledWith(
      "process-postback",
      expect.objectContaining({ followRecheckAttempt: 1 }),
      expect.anything()
    );
  });

  it("sends nothing extra when no acknowledgement message is configured", async () => {
    delete process.env.FOLLOW_RECHECK_ACK_MESSAGE;

    await getProcessor()(createMockPostbackJob(tap));

    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockRedisSet).not.toHaveBeenCalled();
  });
});

describe("ambiguous Meta sends and durable comment claims", () => {
  const withLinks = { ...mockAutomation, trackedLinks: [{ slug: "resource", label: null, destinationUrl: "https://example.com" }] };

  it("never falls back or retries Meta code 1, even though Meta may have sent the message", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([withLinks]);
    mockSendPrivateReplyWithLinkButton.mockRejectedValue(new MetaApiError(1, undefined, undefined, "An unknown error has occurred."));
    await expect(getProcessor()(createMockJob())).rejects.toMatchObject({ name: "UnrecoverableError" });
    expect(mockSendPrivateReplyWithLinkButton).toHaveBeenCalledTimes(1);
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: true }) }));
    expect(mockReleaseDMSlot).not.toHaveBeenCalled();
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
  });

  it("retains the fallback's uncertain outcome instead of replacing it with the first rejection", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([withLinks]);
    mockSendPrivateReplyWithLinkButton.mockRejectedValue(new MetaApiError(100, undefined, undefined, "Unsupported message template"));
    mockSendPrivateReply.mockRejectedValue(new Error("Connection reset after send"));
    await expect(getProcessor()(createMockJob())).rejects.toMatchObject({ name: "UnrecoverableError", message: expect.stringContaining("Connection reset after send") });
    expect(mockSendPrivateReply).toHaveBeenCalledTimes(1);
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dmDeliveryUnconfirmed: true }) }));
  });

  it("blocks the historical code 1 failures before any further network send", async () => {
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "FAILED", attempts: 1, errorMessage: "MetaApiError 1: An unknown error has occurred.", dmDeliveryUnconfirmed: false });
    await getProcessor()(createMockJob());
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: { dmDeliveryUnconfirmed: true } }));
  });

  it("cannot reset the lifetime attempt limit by enqueueing a new job", async () => {
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "FAILED", attempts: 3, dmDeliveryUnconfirmed: false });
    await getProcessor()({ ...createMockJob(), id: "new-poll-job", attemptsMade: 0 });
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
    expect(mockPrisma.dmLog.updateMany).not.toHaveBeenCalled();
  });

  it("allows only the claim winner to send when webhook and polling overlap", async () => {
    let claimed = false;
    mockPrisma.dmLog.updateMany.mockImplementation(async () => {
      if (claimed) return { count: 0 };
      claimed = true;
      return { count: 1 };
    });
    const process = getProcessor();
    await Promise.all([process(createMockJob()), process({ ...createMockJob(), id: "poll-job" })]);
    expect(mockSendPrivateReply).toHaveBeenCalledTimes(1);
  });

  it("keeps the pre-send claim when both success and failure log writes fail", async () => {
    mockPrisma.dmLog.update.mockRejectedValue(new Error("Database unavailable"));
    const process = getProcessor();
    await expect(process(createMockJob())).rejects.toThrow("Database unavailable");
    expect(mockPrisma.dmLog.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dmDeliveryUnconfirmed: true }) }));
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "PENDING", attempts: 1, dmDeliveryUnconfirmed: true });
    await process({ ...createMockJob(), id: "retry-after-db-recovers" });
    expect(mockSendPrivateReply).toHaveBeenCalledTimes(1);
    expect(mockReleaseWorkspaceDMReservation).not.toHaveBeenCalled();
  });

  it("does not send at all when storing the claim fails", async () => {
    mockPrisma.dmLog.updateMany.mockRejectedValue(new Error("Database unavailable"));
    await expect(getProcessor()(createMockJob())).rejects.toThrow("Database unavailable");
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });
});

it("deduplicates a redelivered Meta button tap after queue retention expires", async () => {
  const claims = new Set<string>();
  mockPrisma.postbackDelivery.create.mockImplementation(async ({ data }: { data: { id: string } }) => {
    if (claims.has(data.id)) throw { code: "P2002" };
    claims.add(data.id);
    return data;
  });
  mockPrisma.automation.findFirst.mockResolvedValue(mockAutomation);
  const data = { instagramAccountId: "ig_456", userId: "commenter_999", payload: "reveal:auto_789", mid: "same-meta-tap" };
  const process = getProcessor();
  await process(createMockPostbackJob(data));
  await process({ ...createMockPostbackJob(data), id: "redelivered-after-eviction" });
  expect(mockSendDirectMessage).toHaveBeenCalledTimes(1);
});

it("retains the public reply claim if sending succeeded but its log write failed", async () => {
  const { sendCommentReply } = await import("@/lib/meta/client");
  vi.mocked(sendCommentReply).mockResolvedValue({ id: "public-reply" });
  mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, publicReplyEnabled: true, publicReplyMessages: ["Sent!"] }]);
  mockPrisma.dmLog.update.mockRejectedValueOnce(new Error("Lost database connection after public send"));
  const process = getProcessor();
  await process(createMockJob());
  expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ publicReplyDeliveryUnconfirmed: true }) }));
  mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "SENT", publicReplyDeliveryUnconfirmed: true });
  await process({ ...createMockJob(), id: "next-poll" });
  expect(sendCommentReply).toHaveBeenCalledTimes(1);
  expect(mockSendPrivateReply).toHaveBeenCalledTimes(1);
});

describe("DM Worker — diagnostic canary job", () => {
  it("only stamps the canary key: no database, no Meta call", async () => {
    const set = vi.fn(async () => "OK");
    vi.mocked(getRedisConnection).mockReturnValue({ set } as never);
    const processor = getProcessor();

    await processor({ name: "worker-canary", data: { canary: true }, id: "worker-canary", attemptsMade: 0 });

    expect(set).toHaveBeenCalledWith("health:worker:canary", expect.any(String), "EX", 600);
    expect(mockPrisma.automation.findMany).not.toHaveBeenCalled();
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });
});

describe("commercial denial before a DM send", () => {
  const code = "COMMERCIAL_ACCESS_REQUIRED";
  it("keeps the no-send classification instead of fabricating unknown delivery", () => {
    const denial = new BillingError(code, 402);
    expect(classifySendError(denial)).toBe(denial);
  });

  it("releases both legacy holds for a blocked comment and leaves it human-retryable", async () => {
    mockSendPrivateReply.mockRejectedValueOnce(new BillingError(code, 402));
    const processor = getProcessor();
    await expect(processor(createMockJob())).rejects.toMatchObject({ name: "UnrecoverableError", message: code });
    expect(mockReleaseDMSlot).toHaveBeenCalledExactlyOnceWith("ig_456");
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledExactlyOnceWith("workspace_123", usagePeriodStart);
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      status: "FAILED", dmDeliveryUnconfirmed: false, errorMessage: code, attempts: { decrement: 1 },
    }) }));
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "FAILED", attempts: 0, dmDeliveryUnconfirmed: false, errorMessage: code });
    await processor({ ...createMockJob(), id: "human-retry-after-upgrade" });
    expect(mockSendPrivateReply).toHaveBeenCalledTimes(2);
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SENT" }) }));
  });

  it.each([false, true])("releases the legacy workspace hold and records a blocked %s Story trigger correctly", async story => {
    const storyId = "4028147829863364233";
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true,
      ...(story ? { postId: storyId, postUrl: `https://www.instagram.com/stories/test/${storyId}` } : {}) }]);
    mockSendDirectMessage.mockRejectedValueOnce(new BillingError(code, 402));
    const processor = getProcessor();
    const job = { name: "process-message", id: "message_billing_denied", attemptsMade: 0,
      data: { instagramAccountId: "ig_456", messageId: "mid_billing_denied", senderId: "commenter_999", messageText: "LINK", ...(story ? { storyId } : {}) } };
    await expect(processor(job)).rejects.toMatchObject({ name: "UnrecoverableError", message: code });
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledExactlyOnceWith("workspace_123", usagePeriodStart);
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: false, errorMessage: code, attempts: 0 }),
      update: expect.objectContaining({ status: "FAILED", dmDeliveryUnconfirmed: false, errorMessage: code, attempts: 0 }),
    }));
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "FAILED", dmDeliveryUnconfirmed: false, attempts: 0 });
    await processor({ ...job, id: "human-retry-message-after-upgrade" });
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])("removes only a no-send postback claim and releases its legacy hold (read fallback=%s)", async fallback => {
    const claims = new Set<string>();
    mockPrisma.postbackDelivery.create.mockImplementation(async ({ data }: { data: { id: string } }) => {
      if (claims.has(data.id)) throw { code: "P2002" };
      claims.add(data.id); return data;
    });
    mockPrisma.postbackDelivery.delete.mockImplementation(async ({ where }: { where: { id: string } }) => { claims.delete(where.id); });
    mockPrisma.automation.findFirst.mockResolvedValue(mockAutomation);
    mockSendDirectMessage.mockRejectedValueOnce(new BillingError(code, 402));
    const processor = getProcessor();
    const job = createMockPostbackJob({ instagramAccountId: "ig_456", userId: "commenter_999", payload: "reveal:auto_789", mid: "blocked-tap", ...(fallback ? { fallback: true } : {}) });
    await expect(processor(job)).rejects.toMatchObject({ name: "UnrecoverableError", message: code });
    expect(mockPrisma.postbackDelivery.delete).toHaveBeenCalledOnce();
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledExactlyOnceWith("workspace_123", usagePeriodStart);
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ status: "FAILED", errorMessage: code, dmDeliveryUnconfirmed: false }),
      update: expect.objectContaining({ status: "FAILED", errorMessage: code, dmDeliveryUnconfirmed: false }),
    }));
    expect(claims.size).toBe(0);
    await processor({ ...job, id: "human-retry-postback-after-upgrade" });
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(2);
    expect(claims.size).toBe(1);
  });

  it("records a public reply denied before send without a permanent uncertainty flag", async () => {
    const { sendCommentReply } = await import("@/lib/meta/client");
    vi.mocked(sendCommentReply).mockRejectedValueOnce(new BillingError(code, 402));
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, publicReplyEnabled: true, publicReplyMessages: ["Reply"] }]);
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "SENT", publicReplySentAt: null, publicReplyDeliveryUnconfirmed: false });
    await getProcessor()(createMockJob());
    expect(mockPrisma.dmLog.update).toHaveBeenCalledWith(expect.objectContaining({ data: { publicReplyError: code, publicReplyDeliveryUnconfirmed: false } }));
    expect(mockSendPrivateReply).not.toHaveBeenCalled();
  });
});

describe("stable commercial message purposes in worker flows", () => {
  const messageJob = () => ({ name: "process-message", id: "stable_message_job", attemptsMade: 0,
    data: { instagramAccountId: "ig_456", messageId: "stable_mid", messageText: "LINK", senderId: "commenter_999" } });
  const links = [{ slug: "link", label: "Open", destinationUrl: "https://example.com" }];
  let claims: Set<string>;
  const gateway = () => vi.mocked(commercialMessaging.executeCommercialMessage);
  const purposes = () => vi.mocked(commercialMessaging.withCommercialMessagePurpose);
  beforeEach(() => {
    vi.stubEnv("BILLING_ENABLED", "true");
    claims = new Set();
    mockPrisma.postbackDelivery.create.mockImplementation(async ({ data }: { data: { id: string } }) => {
      if (claims.has(data.id)) throw { code: "P2002" };
      claims.add(data.id); return data;
    });
    mockPrisma.postbackDelivery.delete.mockImplementation(async ({ where }: { where: { id: string } }) => { claims.delete(where.id); });
    vi.spyOn(commercialMessaging, "executeCommercialMessage").mockImplementation(async (_input, send) => send());
    vi.spyOn(commercialMessaging, "withCommercialMessagePurpose");
    vi.spyOn(commercialMessaging, "assertCommercialPublicReply").mockResolvedValue(undefined);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); delete process.env.FOLLOW_RECHECK_ACK_MESSAGE; });

  it.each([true, false])("starts a DM-only campaign with the correct opening (follow required: %s)", async (requireFollow) => {
    const directMessageSince = new Date("2026-11-25T02:55:00Z");
    const campaign = {
      ...mockAutomation, dmTriggerEnabled: true, postId: null, directMessageSince,
      requireFollow, openingDmEnabled: true, openingDmMessage: "Want the links?",
      openingDmButtonLabel: "Send me the link", trackedLinks: links,
      updatedAt: new Date("2026-11-25T02:55:05Z"),
    };
    // A later content edit does not invalidate a pending event. The dedicated
    // DM also takes precedence over the hybrid when both match.
    mockPrisma.automation.findMany.mockResolvedValue([
      { ...mockAutomation, id: "hybrid", dmTriggerEnabled: true }, campaign,
    ]);
    const processor = getProcessor();
    const job = messageJob();
    await processor({ ...job, data: { ...job.data, messageSentAt: directMessageSince.getTime() + 1000 } });
    await processor({ ...job, data: { ...job.data, messageSentAt: directMessageSince.getTime() + 1000, recoveredFromConversation: true } });
    const payload = `${requireFollow ? "followcheck" : "reveal"}:auto_789:open`;
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledExactlyOnceWith(
      "decrypted_token", "ig_456", "commenter_999", "Want the links?", "Send me the link", payload,
    );
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(mockGetUserFollowStatus).not.toHaveBeenCalled();
    if (!requireFollow) {
      mockPrisma.automation.findFirst.mockResolvedValue(campaign);
      await processor(createMockPostbackJob({ instagramAccountId: "ig_456", userId: "commenter_999", payload }));
      expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalledOnce();
    }
  });

  it("ignores a delayed direct-message event from before activation", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{
      ...mockAutomation, dmTriggerEnabled: true, directMessageSince: new Date("2026-11-25T02:55:00Z"),
    }]);
    const job = messageJob();
    await getProcessor()({ ...job, data: { ...job.data, messageSentAt: Date.parse("2026-11-25T02:54:00Z") } });
    expect(mockReserveWorkspaceDMSend).not.toHaveBeenCalled();
  });

  it("uses a stable reveal stage for both plain and link-template variants", async () => {
    const seen = new Map<string, string>();
    gateway().mockImplementation(async (input, send) => {
      const key = input.context.operationId!, fingerprint = JSON.stringify({ kind: input.kind, target: input.targetId, payload: input.payload });
      const previous = seen.get(key);
      if (previous && previous !== fingerprint) throw new BillingError("USAGE_OPERATION_CONFLICT");
      seen.set(key, fingerprint); return send();
    });
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true }]);
    const processor = getProcessor();
    mockSendDirectMessage.mockRejectedValueOnce(new MetaApiError(100, undefined, undefined, "Invalid recipient"));
    await expect(processor(messageJob())).rejects.toBeInstanceOf(MetaApiError);
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true, trackedLinks: links, dmMessage: "Edited template" }]);
    await expect(processor(messageJob())).rejects.toMatchObject({ name: "UnrecoverableError", message: "USAGE_OPERATION_CONFLICT" });
    expect(gateway().mock.calls.map(([input]) => input.context.operationId)).toEqual([
      "stable_message_job:auto_789:primary", "stable_message_job:auto_789:primary",
    ]);
    expect(mockSendDirectMessage).toHaveBeenCalledOnce(); expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
  });

  it("uses a separate reveal fallback only after a proven template rejection", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true, trackedLinks: links }]);
    mockSendDirectMessageWithLinkButton.mockRejectedValueOnce(new MetaApiError(100, undefined, undefined, "Invalid button template"));
    await getProcessor()(messageJob());
    expect(gateway().mock.calls.map(([input]) => input.context.operationId)).toEqual([
      "stable_message_job:auto_789:primary", "stable_message_job:auto_789:primary_fallback",
    ]);
    expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalledOnce(); expect(mockSendDirectMessage).toHaveBeenCalledOnce();
  });

  it.each(["plain", "link", "opening", "follow_prompt"])("scopes the comment's %s message to its logical stage", async variant => {
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation,
      ...(variant === "link" ? { trackedLinks: links } : {}),
      ...(variant === "opening" ? { openingDmEnabled: true, openingDmMessage: "Opening", openingDmButtonLabel: "Open" } : {}),
      ...(variant === "follow_prompt" ? { requireFollow: true } : {}),
    }]);
    if (variant === "follow_prompt") mockGetUserFollowStatus.mockResolvedValue(false);
    await getProcessor()(createMockJob());
    expect(gateway().mock.calls.map(([input]) => input.context.operationId)).toEqual([
      `job_001:auto_789:primary`,
    ]);
  });

  it("uses opening_fallback from the base context after a proven private template rejection", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, trackedLinks: links }]);
    mockSendPrivateReplyWithLinkButton.mockRejectedValueOnce(new MetaApiError(100, undefined, undefined, "Invalid button template"));
    await getProcessor()(createMockJob());
    expect(gateway().mock.calls.map(([input]) => input.context.operationId)).toEqual([
      "job_001:auto_789:primary", "job_001:auto_789:primary_fallback",
    ]);
    expect(mockSendPrivateReplyWithLinkButton).toHaveBeenCalledOnce(); expect(mockSendPrivateReply).toHaveBeenCalledOnce();
  });

  it.each(["comment", "direct"])("never chooses a fallback purpose for an UNKNOWN %s delivery", async flow => {
    const uncertain = classifySendError(new MetaApiError(1, undefined, undefined, "Unknown after send"));
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true, trackedLinks: links }]);
    if (flow === "comment") mockSendPrivateReplyWithLinkButton.mockRejectedValueOnce(uncertain);
    else mockSendDirectMessageWithLinkButton.mockRejectedValueOnce(uncertain);
    await expect(getProcessor()(flow === "comment" ? createMockJob() : messageJob())).rejects.toMatchObject({ name: "UnrecoverableError" });
    expect(purposes().mock.calls.map(([, purpose]) => purpose)).toEqual(["primary"]);
    expect(mockSendPrivateReply).not.toHaveBeenCalled(); expect(mockSendDirectMessage).not.toHaveBeenCalled();
  });

  it("separates acknowledgement from reveal without mutating their shared base operation", async () => {
    process.env.FOLLOW_RECHECK_ACK_MESSAGE = "Checking your follow";
    vi.mocked(getRedisConnection).mockReturnValue({ set: vi.fn(async () => "OK") } as never);
    mockPrisma.automation.findFirst.mockResolvedValue({ ...mockAutomation, requireFollow: true });
    mockGetUserFollowStatus.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const processor = getProcessor(), tap = createMockPostbackJob({ instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789" });
    await processor(tap); await processor({ ...tap, data: { ...tap.data, followRecheckAttempt: 1 } });
    expect(gateway().mock.calls.map(([input]) => input.context.operationId)).toEqual([
      "postback_job_001:auto_789:recheck_ack", "postback_job_001:auto_789:primary",
    ]);
    expect(purposes().mock.calls.map(([input]) => input.operationId)).toEqual([
      "postback_job_001:auto_789", "postback_job_001:auto_789",
    ]);
    expect(mockSendDirectMessage).toHaveBeenCalledTimes(2);
  });

  it.each(["postback", "message"])("uses the follow_prompt purpose for the %s follow gate", async flow => {
    const automation = { ...mockAutomation, dmTriggerEnabled: true, requireFollow: true };
    mockPrisma.automation.findFirst.mockResolvedValue(automation); mockPrisma.automation.findMany.mockResolvedValue([automation]);
    mockGetUserFollowStatus.mockResolvedValue(false);
    await getProcessor()(flow === "message" ? messageJob() : createMockPostbackJob({ instagramAccountId: "ig_456", userId: "commenter_999", payload: "followcheck:auto_789:open" }));
    expect(gateway().mock.calls[0][0].context.operationId).toMatch(/:primary$/);
    expect(mockSendDirectMessageWithButton).toHaveBeenCalledOnce();
  });

  it("uses a stable followup purpose for the delayed message", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue({ ...mockAutomation, followUpEnabled: true, followUpMessage: "Thanks" });
    await getProcessor()({ name: "process-followup", id: "followup_job", attemptsMade: 0,
      data: { automationId: "auto_789", instagramAccountId: "ig_456", userId: "commenter_999" } });
    expect(gateway().mock.calls[0][0].context.operationId).toBe("followup_job:auto_789:followup");
  });

  it("preserves the original context reference and operation in OFF mode", async () => {
    vi.stubEnv("BILLING_ENABLED", "false"); await getProcessor()(createMockJob());
    expect(purposes()).toHaveBeenCalledOnce();
    expect(purposes().mock.results[0].value).toBe(purposes().mock.calls[0][0]);
    expect(gateway().mock.calls[0][0].context.operationId).toBe("job_001:auto_789");
    expect(mockSendPrivateReply).toHaveBeenCalledOnce();
  });

  it("keeps one composed claim while a fallback is unknown, despite another worker and a changed follow branch", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true, trackedLinks: links }]);
    mockSendDirectMessageWithLinkButton.mockRejectedValueOnce(new MetaApiError(100, undefined, undefined, "Invalid button template"));
    let rejectFallback!: (error: unknown) => void, entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    mockSendDirectMessage.mockImplementationOnce(() => { entered(); return new Promise((_resolve, reject) => { rejectFallback = reject; }); });
    const processor = getProcessor(), first = processor(messageJob()); await started;
    try {
      // Different queue attempt and campaign/follow state, same inbound event.
      mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true, requireFollow: true, dmMessage: "Edited" }]);
      mockGetUserFollowStatus.mockResolvedValue(false);
      await processor({ ...messageJob(), id: "stalled_duplicate_job" });
      expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
      expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalledOnce(); expect(mockSendDirectMessage).toHaveBeenCalledOnce();
      expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledExactlyOnceWith("workspace_123", usagePeriodStart);
      expect(mockPrisma.postbackDelivery.create.mock.calls[0][0].data.id).toBe(mockPrisma.postbackDelivery.create.mock.calls[1][0].data.id);
    } finally {
      rejectFallback(classifySendError(new Error("fallback response lost")));
      await expect(first).rejects.toMatchObject({ name: "UnrecoverableError" });
    }
    expect(claims.size).toBe(1); expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
    await processor({ ...messageJob(), id: "another_attempt_after_unknown" });
    expect(mockSendDirectMessageWithButton).not.toHaveBeenCalled();
    expect(gateway().mock.calls.map(([input]) => input.context.operationId)).toEqual([
      "stable_message_job:auto_789:primary", "stable_message_job:auto_789:primary_fallback",
    ]);
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledTimes(2);
    expect(mockReserveDMSlot).not.toHaveBeenCalled();
  });

  it("retains the composed claim after a confirmed send whose final log write failed", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true }]);
    mockPrisma.dmLog.upsert.mockRejectedValueOnce(new Error("final log write failed"));
    const processor = getProcessor();
    await expect(processor(messageJob())).rejects.toThrow("final log write failed");
    expect(claims.size).toBe(1); expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
    await processor({ ...messageJob(), id: "retry_after_log_failure" });
    expect(mockSendDirectMessage).toHaveBeenCalledOnce();
    expect(mockReleaseWorkspaceDMReservation).toHaveBeenCalledExactlyOnceWith("workspace_123", usagePeriodStart);
  });

  it("releases a composed claim only when the gateway proves no send occurred", async () => {
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true }]);
    gateway().mockRejectedValueOnce(new BillingError("COMMERCIAL_ACCESS_REQUIRED", 402));
    const processor = getProcessor();
    await expect(processor(messageJob())).rejects.toMatchObject({ name: "UnrecoverableError", message: "COMMERCIAL_ACCESS_REQUIRED" });
    expect(claims.size).toBe(0); expect(mockPrisma.postbackDelivery.delete).toHaveBeenCalledOnce();
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    await processor({ ...messageJob(), id: "human_retry_after_upgrade" });
    expect(claims.size).toBe(1); expect(mockSendDirectMessage).toHaveBeenCalledOnce();
  });

  it("adds no composed claim or new context identity to a legacy DM trigger", async () => {
    vi.stubEnv("BILLING_ENABLED", "false");
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, dmTriggerEnabled: true }]);
    await getProcessor()(messageJob());
    expect(mockPrisma.postbackDelivery.create).not.toHaveBeenCalled(); expect(mockPrisma.postbackDelivery.delete).not.toHaveBeenCalled();
    expect(gateway().mock.calls[0][0].context.operationId).toBe("stable_message_job:auto_789");
    expect(purposes().mock.results[0].value).toBe(purposes().mock.calls[0][0]);
    expect(mockSendDirectMessage).toHaveBeenCalledOnce();
  });

  it("leaves public replies outside DM purpose/quota handling", async () => {
    const { sendCommentReply } = await import("@/lib/meta/client"); vi.mocked(sendCommentReply).mockResolvedValueOnce({ id: "public" });
    mockPrisma.automation.findMany.mockResolvedValue([{ ...mockAutomation, publicReplyEnabled: true, publicReplyMessages: ["Reply"] }]);
    mockPrisma.dmLog.findUnique.mockResolvedValue({ status: "SENT", publicReplySentAt: null, publicReplyDeliveryUnconfirmed: false });
    await getProcessor()(createMockJob());
    expect(sendCommentReply).toHaveBeenCalledOnce(); expect(purposes()).not.toHaveBeenCalled(); expect(gateway()).not.toHaveBeenCalled();
  });
});
