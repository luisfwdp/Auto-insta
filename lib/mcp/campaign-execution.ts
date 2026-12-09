import { createHash } from "node:crypto";

import { prisma } from "@/lib/db/client";
import { createInstagramContext, type ProviderAccount } from "@/lib/instagram/context";
import { getAllUserMedia, getRecentMediaComments } from "@/lib/instagram/read-content";
import { TRACKED_LINK_ORDER } from "@/lib/tracking/link-order";

const deliveryWindowHours = 72;
const maxComments = 200;
const campaignDetails = {
  instagramAccount: true,
  trackedLinks: { orderBy: TRACKED_LINK_ORDER },
} as const;

export class CampaignExecutionError extends Error {}

export type CampaignActivationActor = { userId: string; grantId: string };

export function instagramMediaKey(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["instagram.com", "www.instagram.com"].includes(url.hostname)) return null;
    return /^\/(?:p|reels?|tv)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function campaignRevision(campaign: {
  id: string;
  updatedAt: Date;
  trackedLinks: { label: string | null; destinationUrl: string; position: number }[];
}) {
  return createHash("sha256").update(JSON.stringify([
    campaign.id,
    campaign.updatedAt.toISOString(),
    campaign.trackedLinks.map(({ label, destinationUrl, position }) => [label, destinationUrl, position]),
  ])).digest("hex");
}

async function getSpecificCommentCampaign(workspaceId: string, id: string) {
  const campaign = await prisma.automation.findFirst({ where: { id, workspaceId }, include: campaignDetails });
  if (!campaign || campaign.instagramAccount.workspaceId !== workspaceId) {
    throw new CampaignExecutionError("Campaign not found in the authorized workspace");
  }
  const mediaKey = instagramMediaKey(campaign.postUrl);
  if (!mediaKey || !campaign.postId || campaign.matchAnyPost || campaign.directMessageSince || campaign.pendingNextReel) {
    throw new CampaignExecutionError("This tool requires a comment campaign with one Instagram post or Reel");
  }
  return { campaign, mediaId: campaign.postId, mediaKey };
}

async function verifyCampaignPost(account: ProviderAccount, mediaId: string, mediaKey: string) {
  const context = await createInstagramContext(account);
  const media = await getAllUserMedia({ context, max: 300 });
  if (!media.some((item) => item.id === mediaId && instagramMediaKey(item.permalink) === mediaKey)) {
    throw new CampaignExecutionError("The post could not be verified on the campaign's Instagram account.");
  }
  return context;
}

export async function activateCommentDraft(
  workspaceId: string, id: string, revision: string, actor: CampaignActivationActor,
) {
  const { campaign, mediaId, mediaKey } = await getSpecificCommentCampaign(workspaceId, id);
  if (campaign.isActive) return { campaignId: id, status: "ALREADY_ACTIVE" };
  if (campaignRevision(campaign) !== revision) {
    throw new CampaignExecutionError("Campaign changed. Review the latest draft before activating.");
  }
  await verifyCampaignPost(campaign.instagramAccount, mediaId, mediaKey);

  return prisma.$transaction(async (tx) => {
    const [member, grant, current] = await Promise.all([
      tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: actor.userId } },
        select: { role: true },
      }),
      tx.mcpGrant.findFirst({
        where: { id: actor.grantId, workspaceId, userId: actor.userId, revokedAt: null, scopes: { has: "campaigns:activate" } },
        select: { id: true },
      }),
      tx.automation.findFirst({ where: { id, workspaceId }, include: campaignDetails }),
    ]);
    if (!grant || (member?.role !== "OWNER" && member?.role !== "ADMIN")) {
      throw new CampaignExecutionError("The connector is no longer authorized to activate this campaign.");
    }
    if (current?.isActive) return { campaignId: id, status: "ALREADY_ACTIVE" };
    if (!current || campaignRevision(current) !== revision) {
      throw new CampaignExecutionError("Campaign changed. Review the latest draft before activating.");
    }
    const overlap = await tx.automation.findFirst({
      where: {
        workspaceId, instagramAccountId: campaign.instagramAccountId, isActive: true,
        OR: [{ postId: mediaId }, { matchAnyPost: true }],
      },
      select: { id: true, name: true },
    });
    if (overlap) {
      throw new CampaignExecutionError("Another active campaign on this profile covers the selected post.");
    }
    await tx.automation.update({ where: { id, workspaceId }, data: { isActive: true } });
    await tx.operationalEvent.create({ data: {
      workspaceId, source: "SYSTEM", message: "Comment campaign activated through MCP",
      payload: { campaignId: id, userId: actor.userId, grantId: actor.grantId, revision },
    } });
    return { campaignId: id, status: "ACTIVE", sendsImmediately: false, eligibleCommentsMayBeProcessedByWorker: true };
  }, { isolationLevel: "Serializable" });
}

export async function getCommentDelivery(workspaceId: string, id: string, commentedBefore?: Date) {
  const { campaign, mediaId, mediaKey } = await getSpecificCommentCampaign(workspaceId, id);
  const context = await verifyCampaignPost(campaign.instagramAccount, mediaId, mediaKey);
  const sinceMs = Date.now() - deliveryWindowHours * 60 * 60 * 1000;
  const comments = await getRecentMediaComments({ context, mediaId, sinceMs, max: maxComments });
  const cohort = [...new Map(comments.filter(({ timestamp, from }) =>
    from?.id !== campaign.instagramAccount.instagramId &&
    (!commentedBefore || (timestamp && Date.parse(timestamp) <= commentedBefore.getTime())),
  ).map((comment) => [comment.id, comment])).values()];
  const logIds = cohort.flatMap(({ id, from }) => from?.id ? [id, `reveal:${from.id}`] : [id]);
  const logs = await prisma.dmLog.findMany({
    where: { workspaceId, instagramAccountId: campaign.instagramAccountId, automationId: id, commentId: { in: logIds } },
    select: { commentId: true, status: true, dmSentAt: true, dmDeliveryUnconfirmed: true, publicReplySentAt: true },
  });
  const byComment = new Map(logs.map((log) => [log.commentId, log]));
  const firstDms = cohort.flatMap(({ id }) => byComment.get(id) ?? []);
  const isSent = (log: (typeof logs)[number] | undefined) =>
    log?.status === "SENT" && Boolean(log.dmSentAt) && !log.dmDeliveryUnconfirmed;
  const recipients = new Set(cohort.flatMap(({ from }) => from?.id ?? []));
  const receivedLink = new Set(
    campaign.openingDmEnabled || campaign.requireFollow
      ? [...recipients].filter((recipient) => isSent(byComment.get(`reveal:${recipient}`)))
      : cohort.flatMap(({ id, from }) => from?.id && isSent(byComment.get(id)) ? [from.id] : []),
  );
  return {
    campaignId: id, isActive: campaign.isActive, postUrl: campaign.postUrl,
    commentedBefore: commentedBefore ?? null, windowHours: deliveryWindowHours,
    mayBeTruncated: comments.length >= maxComments,
    commentsVisible: cohort.length, recipientsIdentified: recipients.size,
    initialDmSent: firstDms.filter(isSent).length,
    initialDmUnconfirmed: firstDms.filter(({ dmDeliveryUnconfirmed }) => dmDeliveryUnconfirmed).length,
    initialDmFailed: firstDms.filter((log) => log.status === "FAILED" && !log.dmDeliveryUnconfirmed).length,
    finalLinkRecipients: receivedLink.size,
    publicRepliesSent: firstDms.filter(({ publicReplySentAt }) => publicReplySentAt).length,
    commentsWithoutLog: cohort.length - firstDms.length,
    note: "Sent is provider-confirmed, not proof of reading. Results exclude comments unavailable from Instagram.",
  };
}
