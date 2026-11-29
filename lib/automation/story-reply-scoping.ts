/**
 * Scope keyword-triggered DM campaigns to exactly one Instagram Story.
 *
 * Backwards compatible: an existing post-specific or any-post campaign without
 * a /stories/{username}/{storyId} permalink still matches ordinary DMs.
 * For a Story campaign, postId is the story ID from the permalink and the
 * incoming message must identify the Story.
 */
export function storyIdFromPermalink(permalink: string | null | undefined): string | null {
  if (!permalink) return null;
  try {
    const url = new URL(permalink);
    if (url.protocol !== "https:" || !["instagram.com", "www.instagram.com"].includes(url.hostname.toLowerCase())) return null;
    return /^\/stories\/[^/]+\/([0-9]+)\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function matchesStoryReplyScope({
  postUrl,
  postId,
  incomingStoryId,
}: {
  postUrl: string | null;
  postId: string | null;
  incomingStoryId: string | undefined;
}): boolean {
  const scopedStoryId = storyIdFromPermalink(postUrl);
  if (!scopedStoryId) return true;
  // Never let a malformed/mismatched target accidentally become global.
  return Boolean(incomingStoryId) && postId === scopedStoryId && incomingStoryId === scopedStoryId;
}

/** GET /{message-id} exposes a reply separately from a Story mention. */
export function storyReplyIdFromConversation(story: unknown): string | undefined {
  if (!story || typeof story !== "object" || !("reply_to" in story)) return;
  const reply = story.reply_to;
  if (!reply || typeof reply !== "object" || !("id" in reply)) return;
  return typeof reply.id === "string" && /^\d+$/.test(reply.id) ? reply.id : undefined;
}

export function publicStoryIdFromOwnedMedia(
  media: Array<{ id: string; permalink?: string }>,
  providerStoryId: string,
): string | undefined {
  const permalink = media.find((item) => item.id === providerStoryId)?.permalink;
  return storyIdFromPermalink(permalink) ?? undefined;
}
