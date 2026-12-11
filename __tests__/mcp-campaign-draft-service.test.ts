import { beforeEach, describe, expect, it, vi } from "vitest";

const { findAccount, createCampaign, listPosts, listStories } = vi.hoisted(() => ({
  findAccount: vi.fn(),
  createCampaign: vi.fn(),
  listPosts: vi.fn(),
  listStories: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({ prisma: {
  instagramAccount: { findFirst: findAccount },
  automation: { create: createCampaign },
} }));
vi.mock("@/lib/instagram/context", () => ({ createInstagramContext: async () => ({
  provider: "META", instagramId: "account_graph_id", accessToken: "fake-test-token",
}) }));
vi.mock("@/lib/instagram/read-content", () => ({ getAllUserMedia: listPosts }));
vi.mock("@/lib/meta/client", () => ({ getActiveInstagramStories: listStories }));

import { createPrismaMcpCampaignService, type CampaignDraftInput } from "@/lib/mcp/campaign-tools";

const service = createPrismaMcpCampaignService("workspace_1");
const draft: CampaignDraftInput = {
  instagram_account_id: "account_1",
  name: "Playlist do Quinteto",
  trigger: "COMMENT",
  objective: "PLAYLIST",
  match_any_post: false,
  match_any_word: false,
  keywords: ["pagode"],
  dm_message: "Aqui vai a playlist. {link}",
  require_follow: false,
  link_button_label: "Ouvir playlist",
  destination_url: "https://example.org/playlist",
};

beforeEach(() => {
  vi.clearAllMocks();
  findAccount.mockResolvedValue({ id: "account_1", workspaceId: "workspace_1", provider: "META" });
  createCampaign.mockResolvedValue({ id: "draft_1", isActive: false });
  listPosts.mockResolvedValue([{ id: "media_1", permalink: "https://www.instagram.com/reel/reel_1/" }]);
  listStories.mockResolvedValue([{ id: "graph_story", permalink: "https://www.instagram.com/stories/profile/123456/" }]);
});

describe("creating a campaign by chatting with PING CHAT MCP", () => {
  it("resolves a pasted Reel URL for the authorized account and persists a paused draft", async () => {
    await expect(service.createDraft({
      ...draft, post_url: "https://instagram.com/reels/reel_1/?igsh=test",
    })).resolves.toMatchObject({ status: "DRAFT", isActive: false, reviewUrl: expect.stringMatching(/\/campaigns\/draft_1\/edit$/) });
    expect(findAccount).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "account_1", workspaceId: "workspace_1" } }));
    expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        workspaceId: "workspace_1", instagramAccountId: "account_1", postId: "media_1",
        postUrl: "https://www.instagram.com/reel/reel_1/", keywords: ["PAGODE"],
        isActive: false, reportShareEnabled: false,
      }),
    }));
  });

  it("rejects another account's post, a mismatched media ID and deceptive hosts before writing", async () => {
    await expect(service.createDraft({ ...draft, post_url: "https://www.instagram.com/reel/foreign/" })).rejects.toThrow("was not found");
    await expect(service.createDraft({ ...draft, post_url: "https://www.instagram.com/reel/reel_1/", post_id: "media_2" })).rejects.toThrow("was not found");
    listPosts.mockClear();
    await expect(service.createDraft({ ...draft, post_url: "https://instagram.com.example.org/reel/reel_1/" })).rejects.toThrow("was not found");
    expect(listPosts).not.toHaveBeenCalled();
    expect(createCampaign).not.toHaveBeenCalled();
  });

  it("stores a standalone DM campaign with the marker used by the existing editor", async () => {
    await service.createDraft({ ...draft, trigger: "DIRECT_MESSAGE" });
    expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ dmTriggerEnabled: true, directMessageSince: expect.any(Date), postId: null, isActive: false }),
    }));
  });

  it("stores a specific post campaign for every comment with the opening and follow buttons and seven public replies", async () => {
    const replies = Array.from({ length: 7 }, (_, index) => `Confira o direct ${index + 1}!`);
    await service.createDraft({
      ...draft,
      post_url: "https://www.instagram.com/p/reel_1/?igsh=share",
      keywords: [],
      match_any_word: true,
      opening_dm_message: "Quer entrar no grupo?",
      opening_dm_button_label: "Me envia o link",
      require_follow: true,
      follow_prompt: "Siga o perfil para continuar.",
      follow_button_label: "Já estou seguindo",
      public_replies: replies,
    });
    expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      postId: "media_1", postUrl: "https://www.instagram.com/reel/reel_1/",
      matchAnyPost: false, matchAnyWord: true, keywords: [],
      openingDmEnabled: true, openingDmMessage: "Quer entrar no grupo?", openingDmButtonLabel: "Me envia o link",
      requireFollow: true, followPromptButtonLabel: "Já estou seguindo",
      publicReplyEnabled: true, publicReplyMessages: replies, publicReplyMessage: replies[0],
      isActive: false,
    }) }));
  });

  it("stores the public Story ID, two buttons in order and matching any text", async () => {
    await service.createDraft({
      ...draft, trigger: "STORY_REPLY", story_url: "https://www.instagram.com/stories/profile/123456/?igsh=x",
      match_any_word: true, keywords: [], secondary_destination_url: "https://example.org/album", secondary_button_label: "Ver o álbum",
    });
    expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        dmTriggerEnabled: true,
        postId: "123456",
        postUrl: "https://www.instagram.com/stories/profile/123456/",
        directMessageSince: null,
        matchAnyWord: true,
        isActive: false,
        trackedLinks: { create: [
          expect.objectContaining({ position: 0, destinationUrl: "https://example.org/playlist" }),
          expect.objectContaining({ position: 1, label: "Ver o álbum", destinationUrl: "https://example.org/album" }),
        ] },
      }),
    }));
  });
});
