/**
 * Recovers missing webhooks for button taps, keyword DMs and text replies to configured Stories.
 *
 * A tap on a follow-prompt or opening-DM button can appear as an inbound
 * message whose text is the button's title. When
 * Meta does not deliver the postback webhook, this pass reads the conversation
 * list the Inbox already uses and enqueues the same job as the webhook path.
 *
 * It only acts for people this account prompted in the last 24 hours (the
 * messaging window), only for an exact button title in the latest run of
 * messages from that person, and at most once per message. It never sends anything
 * itself: the worker's existing postback path keeps every follow, quota and
 * idempotency check.
 *
 * Conversations API (already used by the Inbox, no new permission):
 * https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/conversations-api
 */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/client";
import {
  getDMQueue, getRedisConnection, MESSAGE_JOB_NAME, POSTBACK_JOB_NAME, RECENT_BUTTON_PROMPT_SECONDS, recentButtonPromptKey,
} from "@/lib/queue/client";
import { messageJobId } from "@/lib/queue/message-job-id";
import { createInstagramContext, hasInstagramCredentials } from "@/lib/instagram/context";
import { getActiveInstagramStories, iterateConversations, MetaApiError, RateLimitError } from "@/lib/meta/client";
import { publicStoryIdFromOwnedMedia, storyIdFromPermalink, storyReplyIdFromConversation } from "@/lib/automation/story-reply-scoping";
import { matchKeywords } from "@/lib/utils/keyword-matcher";

export const BUTTON_TAP_LOOKBACK_MS = 24 * 60 * 60 * 1000;
export const BUTTON_TAP_RECOVERED_MESSAGE = "Button taps recovered from conversations";
const DIRECT_MESSAGE_RECOVERED_MESSAGE = "Keyword DMs recovered from conversations";
const STORY_REPLY_RECOVERED_MESSAGE = "Story replies recovered from conversations";
const INBOUND_MESSAGE_LOOKBACK_MS = 10 * 60 * 1000;
const SEEN_TTL_SECONDS = 48 * 60 * 60;
const PENDING_TTL_SECONDS = 60;
const CONVERSATION_SCAN_TIMEOUT_MS = 35_000;
const RECENT_SCAN_TIMEOUT_MS = 18_000;
const RATE_LIMIT_COOLDOWN_SECONDS = 5 * 60;
const RESOLVE_CLAIM = `
  if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
  if ARGV[2] == "0" then return redis.call("DEL", KEYS[1]) end
  redis.call("SET", KEYS[1], "1", "EX", ARGV[2])
  return 1
`;
const DEFAULT_FOLLOW_BUTTON_LABEL = "i'm following";

export type ButtonTapReconcileResult = { accounts: number; recovered: number; errors: number };

const normalize = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

type Candidate = { automationId: string; payload: string };

export async function reconcileButtonTaps(
  now = new Date(),
  mode: "recent" | "full" = "full",
): Promise<ButtonTapReconcileResult> {
  const result: ButtonTapReconcileResult = { accounts: 0, recovered: 0, errors: 0 };
  const since = new Date(now.getTime() - BUTTON_TAP_LOOKBACK_MS);
  const recentOnly = mode === "recent";
  const promptedSince = recentOnly ? new Date(now.getTime() - RECENT_BUTTON_PROMPT_SECONDS * 1000) : since;

  const automations = await prisma.automation.findMany({
    where: {
      isActive: true,
      OR: [
        { requireFollow: true },
        { openingDmEnabled: true },
        { dmTriggerEnabled: true, directMessageSince: { not: null } },
        { dmTriggerEnabled: true, postUrl: { contains: "/stories/" }, createdAt: { gte: since } },
      ],
      instagramAccount: { provider: "META" },
    },
    select: {
      id: true,
      workspaceId: true,
      requireFollow: true,
      followPromptButtonLabel: true,
      openingDmEnabled: true,
      openingDmMessage: true,
      openingDmButtonLabel: true,
      dmTriggerEnabled: true,
      directMessageSince: true,
      postId: true,
      postUrl: true,
      createdAt: true,
      updatedAt: true,
      matchAnyWord: true,
      keywords: true,
      wholeWordMatch: true,
      instagramAccount: {
        select: {
          id: true, instagramId: true, accessToken: true, provider: true,
          workspaceId: true, zernioAccountId: true,
        },
      },
    },
  });

  const byAccount = new Map<string, typeof automations>();
  for (const automation of automations) {
    if (automation.workspaceId !== automation.instagramAccount.workspaceId) continue;
    const list = byAccount.get(automation.instagramAccount.id) ?? [];
    list.push(automation);
    byAccount.set(automation.instagramAccount.id, list);
  }

  for (const group of byAccount.values()) {
    const account = group[0].instagramAccount;
    if (!hasInstagramCredentials(account)) continue;
    const directCampaigns = group.filter((campaign) =>
      campaign.dmTriggerEnabled && campaign.directMessageSince && !campaign.matchAnyWord && campaign.keywords.length > 0,
    );
    const checkKeywordMessages = directCampaigns.length > 0;
    const storyCampaigns = group.filter((campaign) =>
      campaign.dmTriggerEnabled && campaign.postId && storyIdFromPermalink(campaign.postUrl) === campaign.postId
      && campaign.createdAt >= since
    );

    // Button title -> the campaigns on this account that send that button.
    const labels = new Map<string, Candidate[]>();
    const add = (label: string, candidate: Candidate) => {
      const key = normalize(label);
      if (!key) return;
      labels.set(key, [...(labels.get(key) ?? []), candidate]);
    };
    for (const automation of group) {
      const opening = automation.openingDmEnabled && Boolean(automation.openingDmMessage)
        && Boolean(automation.openingDmButtonLabel);
      if (opening) {
        add(automation.openingDmButtonLabel!, {
          automationId: automation.id,
          payload: `${automation.requireFollow ? "followcheck" : "reveal"}:${automation.id}:open`,
        });
      }
      if (automation.requireFollow) {
        add(automation.followPromptButtonLabel || DEFAULT_FOLLOW_BUTTON_LABEL, {
          automationId: automation.id,
          payload: `followcheck:${automation.id}`,
        });
      }
    }

    // No recent prompt from these campaigns means nothing can be waiting, so
    // the account costs no Graph API call.
    const automationIds = group.map((automation) => automation.id);
    const sentByAccount = {
      workspaceId: account.workspaceId,
      instagramAccountId: account.id,
      status: "SENT" as const,
    };
    const recentPrompt = await prisma.dmLog.findFirst({
      where: { ...sentByAccount, automationId: { in: automationIds }, dmSentAt: { gte: promptedSince } },
      select: { id: true },
    });
    const pending = checkKeywordMessages || storyCampaigns.length > 0 || Boolean(recentPrompt);
    if (!pending && !recentOnly) continue;

    let recovered = 0;
    let recoveredMessages = 0;
    let recoveredStoryReplies = 0;
    const redis = getRedisConnection();
    const rateLimitKey = `button_tap_scan_rate_limit:${account.id}`;
    try {
      if (!pending && !await redis.exists(recentButtonPromptKey(account.id))) continue;
      if (await redis.exists(rateLimitKey)) continue;
      const context = await createInstagramContext(account, `button-taps:${account.id}`);
      if (context.provider !== "META") continue;
      result.accounts += 1;
      const signal = AbortSignal.timeout(recentOnly ? RECENT_SCAN_TIMEOUT_MS : CONVERSATION_SCAN_TIMEOUT_MS);
      let ownedStories: Awaited<ReturnType<typeof getActiveInstagramStories>> | undefined;
      const conversations = iterateConversations(
        context.accessToken, account.instagramId, {
          signal,
          firstPageOnly: recentOnly,
          ...(checkKeywordMessages || storyCampaigns.length ? { includeMessageType: true } : {}),
          ...(labels.size ? { includeButtonHistory: true } : {}),
        },
      );
      for await (const conversation of conversations) {
        const messages = conversation.messages?.data ?? [];
        let message = messages[0];
        const userId = message?.from?.id;
        if (!message?.id || !userId || userId === account.instagramId) continue;
        const latestSentAt = message.created_time ? new Date(message.created_time) : null;
        if (!latestSentAt || Number.isNaN(latestSentAt.getTime()) || latestSentAt < since || latestSentAt > now) continue;
        let candidates = message.story || message.is_unsupported ? undefined : labels.get(normalize(message.message));
        const messageText = message.message;
        const isKeywordMessage = checkKeywordMessages && messageText?.trim()
          && !message.story && !message.is_unsupported
          && now.getTime() - latestSentAt.getTime() <= INBOUND_MESSAGE_LOOKBACK_MS
          && directCampaigns.some((campaign) => campaign.directMessageSince && latestSentAt >= campaign.directMessageSince
            && matchKeywords(messageText, campaign.keywords, campaign.wholeWordMatch).matched);
        let storyId: string | undefined;
        const providerStoryId = storyReplyIdFromConversation(message.story);
        if (providerStoryId && messageText?.trim() && !message.is_unsupported
            && now.getTime() - latestSentAt.getTime() <= INBOUND_MESSAGE_LOOKBACK_MS) {
          const eligibleStories = storyCampaigns.filter((campaign) =>
            latestSentAt >= campaign.updatedAt
            && (campaign.matchAnyWord || matchKeywords(messageText, campaign.keywords, campaign.wholeWordMatch).matched)
          );
          if (!eligibleStories.length) continue;
          const matchesCampaign = (id: string | undefined) => eligibleStories.some((campaign) => campaign.postId === id);
          if (matchesCampaign(providerStoryId)) {
            storyId = providerStoryId;
          } else {
            const seenKey = `keyword_dm_seen:${account.instagramId}:${message.id}`;
            if (await redis.exists(seenKey)) continue;
            ownedStories ??= await getActiveInstagramStories(context.accessToken, account.instagramId).catch(() => {
              // A failure on the Stories edge must not stop this account's DM
              // and button recovery or put its conversations into cooldown.
              result.errors += 1;
              return [];
            });
            const publicStoryId = publicStoryIdFromOwnedMedia(ownedStories, providerStoryId);
            if (matchesCampaign(publicStoryId)) storyId = publicStoryId;
          }
        }
        let sentAt = latestSentAt;
        if (!candidates && !isKeywordMessage && !storyId && labels.size) {
          for (const earlier of messages.slice(1)) {
            // Stop at an account reply or a different/unknown sender.
            if (earlier.from?.id !== userId) break;
            const earlierAt = earlier.created_time ? new Date(earlier.created_time) : null;
            if (!earlierAt || Number.isNaN(earlierAt.getTime()) || earlierAt < since || earlierAt > sentAt) break;
            if (!earlier.id || earlier.story || earlier.is_unsupported) continue;
            const matches = labels.get(normalize(earlier.message));
            if (!matches) continue;
            message = earlier;
            sentAt = earlierAt;
            candidates = matches;
            break;
          }
        }
        if (!candidates && !isKeywordMessage && !storyId) continue;

        // The campaign that most recently contacted this person before the
        // tap decides which button it was. No prior contact, no action.
        const prompted = candidates?.length ? await prisma.dmLog.findFirst({
          where: {
            ...sentByAccount,
            automationId: { in: candidates.map((candidate) => candidate.automationId) },
            commenterId: userId,
            dmSentAt: { gte: since, lte: sentAt },
          },
          orderBy: [{ dmSentAt: "desc" }, { id: "desc" }],
          select: { automationId: true },
        }) : null;
        const candidate = candidates?.find((item) => item.automationId === prompted?.automationId);
        if (!candidate && !isKeywordMessage && !storyId) continue;

        const seenKey = `${candidate ? "button_tap_seen" : "keyword_dm_seen"}:${account.instagramId}:${message.id}`;
        const claim = randomUUID();
        if (await redis.set(seenKey, claim, "EX", PENDING_TTL_SECONDS, "NX") !== "OK") continue;

        let enqueued = true;
        try {
          const queue = getDMQueue();
          if (candidate) await queue.add(
            POSTBACK_JOB_NAME,
            {
              instagramAccountId: account.instagramId,
              accountConnectionId: account.id,
              userId,
              payload: candidate.payload,
              mid: message.id,
              tapTimeSeconds: Math.floor(sentAt.getTime() / 1000),
            },
            // Same job identity as the webhook when Meta supplies the same mid.
            { jobId: `postback_${account.instagramId}_${userId}_${message.id.replace(/:/g, "_")}` }
          ); else {
            const jobId = messageJobId(account.instagramId, message.id);
            if (storyId && await queue.getJob(jobId)) {
              enqueued = false;
            } else await queue.add(
              MESSAGE_JOB_NAME,
              {
                instagramAccountId: account.instagramId,
                accountConnectionId: account.id,
                senderId: userId,
                messageId: message.id,
                messageText: messageText!,
                messageSentAt: sentAt.getTime(),
                ...(storyId ? { storyId } : {}),
                recoveredFromConversation: true,
              },
              { jobId },
            );
          }
        } catch (error) {
          await redis.eval(RESOLVE_CLAIM, 1, seenKey, claim, 0).catch(() => {});
          throw error;
        }

        // If a process or Redis fails here, the short claim expires. The job
        // id and the DM worker's durable per-tap send claim cover a retry.
        if (await redis.eval(RESOLVE_CLAIM, 1, seenKey, claim, SEEN_TTL_SECONDS) === 1 && enqueued) {
          if (candidate) recovered += 1;
          else if (storyId) recoveredStoryReplies += 1;
          else recoveredMessages += 1;
        }
      }
    } catch (error) {
      result.errors += 1;
      if (error instanceof RateLimitError ||
          (error instanceof MetaApiError && [32, 80001, 80002, 80006].includes(error.code))) {
        await redis.set(rateLimitKey, "1", "EX", RATE_LIMIT_COOLDOWN_SECONDS).catch(() => {});
      }
    }

    result.recovered += recovered + recoveredMessages + recoveredStoryReplies;
    for (const [message, count] of [
      [BUTTON_TAP_RECOVERED_MESSAGE, recovered],
      [DIRECT_MESSAGE_RECOVERED_MESSAGE, recoveredMessages],
      [STORY_REPLY_RECOVERED_MESSAGE, recoveredStoryReplies],
    ] as const) {
      if (!count) continue;
      // Counts only: no recipient id, name or message text.
      await prisma.operationalEvent
        .create({
          data: {
            workspaceId: group[0].workspaceId,
            source: "SYSTEM",
            level: "INFO",
            message,
            payload: { recovered: count },
          },
        })
        .catch(() => {});
    }
  }

  return result;
}
