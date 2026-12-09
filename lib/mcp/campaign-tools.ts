import { z } from "zod";

import type { McpServer } from "@modelcontextprotocol/server";
import { httpUrl } from "@/lib/api/http-url";
import { storyIdFromPermalink } from "@/lib/automation/story-reply-scoping";
import { createInstagramContext } from "@/lib/instagram/context";
import { getAllUserMedia } from "@/lib/instagram/read-content";
import { getActiveInstagramStories } from "@/lib/meta/client";
import { buildInitialCampaignLinks } from "@/lib/campaigns/links";
import { prisma } from "@/lib/db/client";
import {
  activateCommentDraft,
  CampaignExecutionError,
  campaignRevision,
  getCommentDelivery,
  instagramMediaKey,
  type CampaignActivationActor,
} from "@/lib/mcp/campaign-execution";
import { generateReportShareSlug } from "@/lib/reports/share";
import { TRACKED_LINK_ORDER } from "@/lib/tracking/link-order";

const triggerSchema = z.enum(["COMMENT", "DIRECT_MESSAGE", "STORY_REPLY"]);
const objectiveSchema = z.enum(["SALES", "PLAYLIST", "EBOOK", "LEADS", "FOLLOWERS"]);

const draftInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    objective: objectiveSchema,
    instagram_account_id: z.string().min(1),
    trigger: triggerSchema.default("COMMENT"),
    post_id: z.string().trim().min(1).max(128).optional().describe("Legacy media ID. Prefer post_url."),
    post_url: httpUrl.optional().describe("Instagram post or Reel link for a COMMENT campaign."),
    story_url: httpUrl.optional().describe("Active Instagram Story link for a STORY_REPLY campaign."),
    match_any_post: z.boolean().default(false).describe("Set only when explicitly requested for comments across all posts."),
    keywords: z.array(z.string().trim().min(1).max(50)).max(10).default([]),
    match_any_word: z.boolean().default(false).describe("Set only when explicitly requested for any comment or Story reply."),
    dm_message: z.string().trim().min(1).max(1000),
    public_reply: z.string().trim().max(1000).optional(),
    public_replies: z.array(z.string().trim().min(1).max(1000)).min(1).max(10).optional()
      .describe("Rotating public replies to eligible comments. Use this or public_reply."),
    opening_dm_message: z.string().trim().min(1).max(1000).optional(),
    opening_dm_button_label: z.string().trim().min(1).max(64).optional(),
    destination_url: httpUrl.optional(),
    link_button_label: z.string().trim().max(20).optional(),
    secondary_destination_url: httpUrl.optional(),
    secondary_button_label: z.string().trim().max(20).optional(),
    require_follow: z.boolean().default(false),
    follow_prompt: z.string().trim().max(1000).optional(),
    follow_button_label: z.string().trim().max(20).optional(),
  })
  .refine((value) => value.match_any_word || value.keywords.length > 0, {
    message: "Provide at least one keyword or explicitly match any text",
    path: ["keywords"],
  })
  .refine((value) => {
    const specificPost = Boolean(value.post_url || value.post_id);
    if (value.trigger === "COMMENT") return !value.story_url && value.match_any_post !== specificPost;
    if (specificPost || value.match_any_post || value.public_reply || value.public_replies) return false;
    return value.trigger === "STORY_REPLY" ? Boolean(value.story_url) : !value.story_url && !value.match_any_word;
  }, {
    message: "For comments choose one post/Reel or all posts. For Story replies supply a Story link. For standalone DMs use a keyword and no post or Story.",
    path: ["trigger"],
  })
  .refine((value) => !value.public_replies || value.public_reply === undefined, {
    message: "Provide either public_reply or public_replies",
    path: ["public_replies"],
  })
  .refine((value) => {
    if (!value.opening_dm_message && !value.opening_dm_button_label) return true;
    return value.trigger === "COMMENT" && Boolean(value.opening_dm_message && value.opening_dm_button_label);
  }, {
    message: "An opening DM needs both a message and a button label on a comment campaign",
    path: ["opening_dm_message"],
  })
  .refine((value) => !value.secondary_destination_url || Boolean(value.destination_url), {
    message: "Provide a primary link before adding a second button",
    path: ["secondary_destination_url"],
  })
  .refine(
    (value) =>
      !value.require_follow ||
      (Boolean(value.follow_prompt) && Boolean(value.follow_button_label)),
    {
      message: "Follow-gated drafts need prompt and button label",
      path: ["follow_prompt"],
    }
  );

export type CampaignDraftInput = z.infer<typeof draftInputSchema>;

function draftUrl(id: string) {
  return new URL(`/campaigns/${encodeURIComponent(id)}/edit`, process.env.NEXTAUTH_URL ?? "http://localhost:3000").href;
}

const POST_NOT_FOUND = "This post or Reel was not found among the connected account's latest 300 publications";
const STORY_NOT_FOUND = "This Story was not found among the connected account's active Stories";
const STORY_REQUIRES_META = "Story drafts require an Instagram account connected through Meta";
const SUPPORTED_PUBLIC_ERRORS = [
  "Draft not found in the authorized workspace",
  "Instagram account not found in the authorized workspace",
  POST_NOT_FOUND,
  STORY_NOT_FOUND,
  STORY_REQUIRES_META,
];

export type McpCampaignService = {
  listAccounts(): Promise<unknown>;
  listCampaigns(): Promise<unknown>;
  createDraft(input: CampaignDraftInput): Promise<unknown>;
  previewDraft(id: string): Promise<unknown>;
  prepareActivation(id: string): Promise<unknown>;
  activateDraft?(id: string, revision: string): Promise<unknown>;
  getCommentDelivery?(id: string, commentedBefore?: Date): Promise<unknown>;
};

function configuredWorkspaceId(explicitWorkspaceId?: string) {
  const workspaceId = explicitWorkspaceId?.trim() || process.env.PINGCHAT_MCP_WORKSPACE_ID?.trim();
  if (!workspaceId) {
    throw new Error("PINGCHAT_MCP_WORKSPACE_ID is required for campaign tools");
  }
  return workspaceId;
}

export function createPrismaMcpCampaignService(workspace?: string, actor?: CampaignActivationActor): McpCampaignService {
  const workspaceId = configuredWorkspaceId(workspace);

  async function findDraft(id: string) {
    const draft = await prisma.automation.findFirst({
      where: { id, workspaceId, isActive: false },
      include: {
        instagramAccount: { select: { id: true, username: true } },
        trackedLinks: { orderBy: TRACKED_LINK_ORDER },
      },
    });
    if (!draft) throw new Error("Draft not found in the authorized workspace");
    return draft;
  }

  return {
    ...(actor ? {
      activateDraft: (id, revision) => activateCommentDraft(workspaceId, id, revision, actor),
    } : {}),
    getCommentDelivery: (id, commentedBefore) => getCommentDelivery(workspaceId, id, commentedBefore),
    listAccounts() {
      return prisma.instagramAccount.findMany({
        where: { workspaceId },
        select: {
          id: true,
          username: true,
          name: true,
          provider: true,
          webhookSubscribed: true,
          connectedAt: true,
        },
        orderBy: { connectedAt: "desc" },
      });
    },
    listCampaigns() {
      return prisma.automation.findMany({
        where: { workspaceId },
        select: {
          id: true,
          name: true,
          goal: true,
          isActive: true,
          keywords: true,
          postId: true,
          postUrl: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
    },
    async createDraft(input) {
      const account = await prisma.instagramAccount.findFirst({
        where: { id: input.instagram_account_id, workspaceId },
        select: { id: true, instagramId: true, accessToken: true, provider: true, zernioAccountId: true, workspaceId: true },
      });
      if (!account) throw new Error("Instagram account not found in the authorized workspace");

      let postId = input.post_id ?? null;
      let postUrl: string | null = null;
      if (input.post_url) {
        const shortcode = instagramMediaKey(input.post_url);
        if (!shortcode) throw new Error(POST_NOT_FOUND);
        const media = await getAllUserMedia({ context: await createInstagramContext(account), max: 300 });
        const post = media.find((item) => instagramMediaKey(item.permalink) === shortcode);
        if (!post?.permalink || (postId && post.id !== postId)) throw new Error(POST_NOT_FOUND);
        postId = post.id;
        const url = new URL(post.permalink);
        postUrl = `${url.origin}${url.pathname}`;
      }
      if (input.story_url) {
        const storyId = storyIdFromPermalink(input.story_url);
        if (!storyId) throw new Error(STORY_NOT_FOUND);
        const context = await createInstagramContext(account);
        if (context.provider !== "META") throw new Error(STORY_REQUIRES_META);
        const stories = await getActiveInstagramStories(context.accessToken, context.instagramId);
        const story = stories.find((item) => storyIdFromPermalink(item.permalink) === storyId);
        if (!story?.permalink) throw new Error(STORY_NOT_FOUND);
        postId = storyId;
        const url = new URL(story.permalink);
        postUrl = `${url.origin}${url.pathname}`;
      }

      const publicReplies = input.public_replies ?? (input.public_reply ? [input.public_reply] : []);
      const links = buildInitialCampaignLinks({
        workspaceId,
        primaryUrl: input.destination_url,
        secondaryUrl: input.secondary_destination_url,
        secondaryLabel: input.secondary_button_label,
      });
      const draft = await prisma.automation.create({
        data: {
          workspaceId,
          instagramAccountId: account.id,
          name: input.name,
          goal: input.objective,
          postId,
          postUrl,
          matchAnyPost: input.match_any_post,
          matchAnyWord: input.match_any_word,
          dmTriggerEnabled: input.trigger !== "COMMENT",
          directMessageSince: input.trigger === "DIRECT_MESSAGE" ? new Date() : null,
          keywords: input.match_any_word ? [] : [...new Set(input.keywords.map((value) => value.toLocaleUpperCase("pt-BR")))],
          dmMessage: input.dm_message,
          openingDmEnabled: Boolean(input.opening_dm_message),
          openingDmMessage: input.opening_dm_message ?? null,
          openingDmButtonLabel: input.opening_dm_button_label ?? null,
          linkButtonLabel: input.link_button_label || null,
          requireFollow: input.require_follow,
          followPromptMessage: input.require_follow ? input.follow_prompt : null,
          followPromptButtonLabel: input.require_follow ? input.follow_button_label : null,
          publicReplyEnabled: publicReplies.length > 0,
          publicReplyMessage: publicReplies[0] ?? null,
          publicReplyMessages: publicReplies,
          isActive: false,
          reportShareSlug: generateReportShareSlug(),
          reportShareEnabled: false,
          ...(links.length > 0 ? { trackedLinks: { create: links } } : {}),
        },
        select: { id: true, name: true, isActive: true, createdAt: true },
      });
      return { ...draft, status: "DRAFT", reviewUrl: draftUrl(draft.id) };
    },
    async previewDraft(id) {
      const draft = await findDraft(id);
      return {
        id: draft.id,
        ...(actor ? { revision: campaignRevision(draft) } : {}),
        status: "DRAFT",
        name: draft.name,
        objective: draft.goal,
        account: draft.instagramAccount,
        trigger: {
          postId: draft.postId,
          postUrl: draft.postUrl,
          type: draft.directMessageSince ? "DIRECT_MESSAGE" : storyIdFromPermalink(draft.postUrl) ? "STORY_REPLY" : "COMMENT",
          matchAnyPost: draft.matchAnyPost,
          matchAnyWord: draft.matchAnyWord,
          keywords: draft.keywords,
        },
        delivery: {
          dmMessage: draft.dmMessage,
          openingDmMessage: draft.openingDmMessage,
          openingDmButtonLabel: draft.openingDmButtonLabel,
          publicReplies: draft.publicReplyMessages,
          requireFollow: draft.requireFollow,
          followPrompt: draft.followPromptMessage,
          followButtonLabel: draft.followPromptButtonLabel,
        },
        links: draft.trackedLinks.map((link, index) => ({
          label: index === 0 ? draft.linkButtonLabel || "Open link" : link.label,
          destinationUrl: link.destinationUrl,
        })),
        impact: {
          activatesForFutureEvents: true,
          eligibleCommentsMayBeProcessedByWorker: Boolean(instagramMediaKey(draft.postUrl) && draft.postId),
          sendsImmediately: false,
        },
      };
    },
    async prepareActivation(id) {
      const draft = await findDraft(id);
      return {
        draftId: draft.id,
        status: "AWAITING_HUMAN_APPROVAL",
        approvalUrl: draftUrl(draft.id),
        instructions: actor
          ? "Review the draft, then explicitly approve activation in this MCP client or in PING CHAT."
          : "Review the preview, then activate the campaign in PING CHAT.",
        sendsImmediately: false,
      };
    },
  };
}

function result(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: { result: value },
  };
}

async function safeResult(operation: () => Promise<unknown>) {
  try {
    return result(await operation());
  } catch (error) {
    const message =
      error instanceof Error &&
      (SUPPORTED_PUBLIC_ERRORS.includes(error.message) || error instanceof CampaignExecutionError)
        ? error.message
        : "PING CHAT could not complete this operation";
    return {
      content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
      isError: true,
    };
  }
}

export function registerCampaignTools(
  server: McpServer,
  service: McpCampaignService,
  permissions = { accountsRead: true, campaignsRead: true, draftsWrite: true }
) {
  server.registerTool(
    "get_campaign_capabilities",
    { description: "Describe safe PING CHAT campaign capabilities and approval limits", annotations: { readOnlyHint: true } },
    async () =>
      result({
        objectives: objectiveSchema.options,
        triggers: triggerSchema.options,
        draftPersistence: true,
        humanApprovalRequired: true,
        mcpActivation: permissions.draftsWrite && Boolean(service.activateDraft),
        immediateDmSending: false,
        maxKeywords: 10,
      })
  );
  if (permissions.accountsRead) server.registerTool(
    "list_instagram_accounts",
    { description: "List Instagram accounts in the pre-authorized workspace", annotations: { readOnlyHint: true } },
    async () => safeResult(() => service.listAccounts())
  );
  if (permissions.campaignsRead) server.registerTool(
    "list_campaigns",
    { description: "List campaigns and drafts in the pre-authorized workspace", annotations: { readOnlyHint: true } },
    async () => safeResult(() => service.listCampaigns())
  );
  if (permissions.draftsWrite) server.registerTool(
    "create_campaign_draft",
    {
      description: "Create an inactive campaign draft. Use post_url for a specific Instagram post or Reel and match_any_word for any comment. Supply public_replies to rotate public replies. For standalone DMs use DIRECT_MESSAGE and a keyword. For Story replies use STORY_REPLY and the active Story URL.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      inputSchema: draftInputSchema,
    },
    async (input) => safeResult(() => service.createDraft(input))
  );
  if (permissions.draftsWrite) server.registerTool(
    "preview_campaign_draft",
    {
      description: "Return the canonical preview and impact of an inactive draft",
      annotations: { readOnlyHint: true },
      inputSchema: z.object({ draft_id: z.string().min(1) }),
    },
    async ({ draft_id }) => safeResult(() => service.previewDraft(draft_id))
  );
  if (permissions.draftsWrite) server.registerTool(
    "prepare_campaign_activation",
    {
      description: "Return a PING CHAT approval URL. This tool never activates a campaign.",
      annotations: { readOnlyHint: true },
      inputSchema: z.object({ draft_id: z.string().min(1) }),
    },
    async ({ draft_id }) => safeResult(() => service.prepareActivation(draft_id))
  );
  const activateDraft = service.activateDraft;
  if (permissions.draftsWrite && activateDraft) server.registerTool(
    "activate_comment_campaign",
    {
      description: "Activate exactly one reviewed campaign for comments on a specific post. Show the preview and obtain explicit user approval for that version before calling. The worker may process eligible existing comments.",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      inputSchema: z.object({ draft_id: z.string().min(1), revision: z.hash("sha256"), confirm: z.literal(true) }),
    },
    async ({ draft_id, revision }) => safeResult(() => activateDraft(draft_id, revision)),
  );
  const getDelivery = service.getCommentDelivery;
  if (permissions.campaignsRead && getDelivery) server.registerTool(
    "get_campaign_comment_delivery",
    {
      description: "Verify aggregate opening DM, final link and public reply delivery for recent visible comments on this campaign's post. To verify an earlier cohort, supply commented_before as an ISO date-time.",
      annotations: { readOnlyHint: true, openWorldHint: true },
      inputSchema: z.object({ campaign_id: z.string().min(1), commented_before: z.iso.datetime({ offset: true }).optional() }),
    },
    async ({ campaign_id, commented_before }) =>
      safeResult(() => getDelivery(campaign_id, commented_before ? new Date(commented_before) : undefined)),
  );
}
