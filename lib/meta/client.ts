import {
  getMetaGraphApiVersion,
  requireEnv,
  usesFacebookGraph,
} from "@/lib/env";

function instagramGraphBase() {
  const host =
    usesFacebookGraph()
      ? "graph.facebook.com"
      : "graph.instagram.com";
  return `https://${host}/${getMetaGraphApiVersion()}`;
}

function facebookGraphBase() {
  return `https://graph.facebook.com/${getMetaGraphApiVersion()}`;
}

function legacyInstagramGraphBase() {
  return `https://graph.instagram.com/${getMetaGraphApiVersion()}`;
}

export class MetaApiError extends Error {
  constructor(
    public code: number,
    public subcode: number | undefined,
    public fbTraceId: string | undefined,
    message: string
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

export class TokenExpiredError extends MetaApiError {
  constructor(message: string, fbTraceId?: string) {
    super(190, undefined, fbTraceId, message);
    this.name = "TokenExpiredError";
  }
}

export class RateLimitError extends MetaApiError {
  constructor(message: string, fbTraceId?: string) {
    super(368, undefined, fbTraceId, message);
    this.name = "RateLimitError";
  }
}

export class PermissionError extends MetaApiError {
  constructor(message: string, fbTraceId?: string) {
    super(100, undefined, fbTraceId, message);
    this.name = "PermissionError";
  }
}

interface GraphApiError {
  error: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

export interface InstagramUser {
  id: string;
  // Instagram professional account ID. This — not `id` (the app-scoped ID) —
  // is what appears as entry.id in webhooks and is used by the messaging API.
  user_id?: string;
  username: string;
  name?: string;
  profile_picture_url?: string;
  // Current follower total. Point-in-time only — Instagram exposes no history
  // for this field, so long-run trends come from FollowerSnapshot instead.
  followers_count?: number;
}

export interface InstagramComment {
  id: string;
  text: string;
  from?: {
    id: string;
    username?: string;
  };
  timestamp: string;
  // Present when the comments query asks for replies{from}. Used to tell whether
  // the account owner has already replied to this comment.
  replies?: {
    data?: { id: string; from?: { id: string; username?: string } }[];
  };
}

export interface InstagramMedia {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  timestamp: string;
  permalink?: string;
  like_count?: number;
  comments_count?: number;
}

export interface InstagramMediaInsights {
  views?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  saved?: number;
  shares?: number;
  total_interactions?: number;
}

interface TokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
}

async function handleResponse<T>(response: Response): Promise<T> {
  const data = await response.json();

  if (!response.ok || (data as GraphApiError).error) {
    const err = (data as GraphApiError).error;
    const code = err?.code ?? response.status;
    const subcode = err?.error_subcode;
    const traceId = err?.fbtrace_id;
    // Without the path a Meta error is unattributable: a connect runs several
    // calls in a row that fail with the identical message. The query string is
    // dropped on purpose — it carries the access token.
    let path = "";
    try {
      path = ` (${new URL(response.url).pathname})`;
    } catch {}
    const message = `${err?.message ?? "Unknown Meta API error"}${path} [code=${code} sub=${subcode ?? "-"} type=${err?.type ?? "-"} trace=${traceId ?? "-"}]`;

    switch (code) {
      case 190:
        throw new TokenExpiredError(message, traceId);
      case 368:
      case 4:
      case 17:
        throw new RateLimitError(message, traceId);
      case 10:
      case 100:
      case 200:
        throw new PermissionError(message, traceId);
      default:
        throw new MetaApiError(code, subcode, traceId, message);
    }
  }

  return data as T;
}

export async function sendPrivateReply(
  accessToken: string,
  instagramAccountId: string,
  commentId: string,
  message: string
): Promise<{ recipient_id: string; message_id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        recipient: { comment_id: commentId },
        message: { text: message },
      }),
    }
  );

  return handleResponse(response);
}

/**
 * Send a private reply to a comment as a button template — an opening message
 * plus a postback button. Tapping the button opens the conversation and fires
 * a `messaging_postbacks` webhook carrying `payload`, which we use to deliver
 * the follow-up ("reveal") message.
 */
export async function sendPrivateReplyWithButton(
  accessToken: string,
  instagramAccountId: string,
  commentId: string,
  text: string,
  buttonTitle: string,
  payload: string
): Promise<{ recipient_id: string; message_id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        recipient: { comment_id: commentId },
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "button",
              // Button template text is capped at 640 chars by Meta.
              text: text.slice(0, 640),
              buttons: [
                { type: "postback", title: buttonTitle.slice(0, 20), payload },
              ],
            },
          },
        },
      }),
    }
  );

  return handleResponse(response);
}

/**
 * Send a direct message (to a user's IGSID) as a button template with a single
 * postback button. Used to re-prompt a user during follow-gating, so tapping
 * the button fires another `messaging_postbacks` webhook carrying `payload`.
 */
export async function sendDirectMessageWithButton(
  accessToken: string,
  instagramAccountId: string,
  userId: string,
  text: string,
  buttonTitle: string,
  payload: string
): Promise<{ recipient_id: string; message_id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        recipient: { id: userId },
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "button",
              text: text.slice(0, 640),
              buttons: [
                { type: "postback", title: buttonTitle.slice(0, 20), payload },
              ],
            },
          },
        },
      }),
    }
  );

  return handleResponse(response);
}

/**
 * Check whether a user (by their IGSID) follows the business account, via the
 * Instagram Messaging profile API. Available for users in an active
 * conversation (e.g. after a private reply or a button tap). Returns true or
 * false, or `null` when Meta does not return the field — so callers can decide
 * how to treat the unverifiable case.
 */
export async function getUserFollowStatus(
  accessToken: string,
  recipientId: string
): Promise<boolean | null> {
  const url = new URL(`${instagramGraphBase()}/${recipientId}`);
  url.searchParams.set("fields", "is_user_follow_business");

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return null;
    const data = await response.json();
    return typeof data?.is_user_follow_business === "boolean"
      ? data.is_user_follow_business
      : null;
  } catch {
    return null;
  }
}

/**
 * A tappable web_url button in a DM button template. Instagram's button
 * template supports up to 3 buttons; titles are capped at 20 chars by Meta.
 */
export interface LinkButton {
  title: string;
  url: string;
}

function toWebUrlButtons(buttons: LinkButton[]) {
  return buttons
    .slice(0, 3)
    .map((b) => ({ type: "web_url", url: b.url, title: b.title.slice(0, 20) }));
}

/**
 * Send a private reply to a comment as a button template with up to 3 web_url
 * buttons — the reveal message plus tappable link buttons (for campaigns with
 * no opening DM, where the reveal is delivered straight to the comment).
 */
export async function sendPrivateReplyWithLinkButton(
  accessToken: string,
  instagramAccountId: string,
  commentId: string,
  text: string,
  buttons: LinkButton[]
): Promise<{ recipient_id: string; message_id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        recipient: { comment_id: commentId },
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "button",
              text: text.slice(0, 640),
              buttons: toWebUrlButtons(buttons),
            },
          },
        },
      }),
    }
  );

  return handleResponse(response);
}

/**
 * Send a plain-text direct message to a user by their Instagram-scoped ID.
 * Used to deliver the reveal message after a button postback.
 */
export async function sendDirectMessage(
  accessToken: string,
  instagramAccountId: string,
  userId: string,
  message: string
): Promise<{ recipient_id: string; message_id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        recipient: { id: userId },
        message: { text: message },
      }),
    }
  );

  return handleResponse(response);
}

/**
 * Send a direct message as a button template with up to 3 web_url buttons —
 * the reveal message plus tappable link buttons (cleaner than inline URLs).
 */
export async function sendDirectMessageWithLinkButton(
  accessToken: string,
  instagramAccountId: string,
  userId: string,
  text: string,
  buttons: LinkButton[]
): Promise<{ recipient_id: string; message_id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        recipient: { id: userId },
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "button",
              text: text.slice(0, 640),
              buttons: toWebUrlButtons(buttons),
            },
          },
        },
      }),
    }
  );

  return handleResponse(response);
}

export async function sendCommentReply(
  accessToken: string,
  commentId: string,
  message: string
): Promise<{ id: string }> {
  const response = await fetch(
    `${instagramGraphBase()}/${commentId}/replies`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ message }),
    }
  );

  return handleResponse(response);
}

export async function getMediaComments(
  accessToken: string,
  mediaId: string
): Promise<InstagramComment[]> {
  const url = new URL(`${instagramGraphBase()}/${mediaId}/comments`);
  url.searchParams.set("fields", "id,text,from,timestamp");
  url.searchParams.set("access_token", accessToken);

  const response = await fetch(url.toString());
  const data = await handleResponse<{ data: InstagramComment[] }>(response);
  return data.data;
}

type CommentPage = { data: InstagramComment[]; paging?: { next?: string } };
const COMMENT_PAGE_SIZES = [50, 25, 10] as const;

/**
 * Meta answers a busy post with error code 1 ("Please reduce the amount of data
 * you're asking for") when a page of comments with nested replies is too heavy.
 * Retry the same cursor with a smaller page instead of failing the whole sweep.
 * https://developers.facebook.com/docs/graph-api/results (limit paging)
 */
async function fetchCommentPage(url: string): Promise<CommentPage> {
  const requested = Number(new URL(url).searchParams.get("limit")) || COMMENT_PAGE_SIZES[0];
  const sizes = [requested, ...COMMENT_PAGE_SIZES.filter((size) => size < requested)];
  let lastError: unknown;
  for (const size of sizes) {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set("limit", String(size));
    try {
      return await handleResponse<CommentPage>(await fetch(pageUrl.toString()));
    } catch (error) {
      const tooMuchData = error instanceof MetaApiError && error.code === 1
        && /reduce the amount of data/i.test(error.message);
      if (!tooMuchData) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * Recent comments on a media, newest first, each with its replies so the caller
 * can tell whether the account owner has already responded. Pagination stops as
 * soon as it reaches comments older than `sinceMs` (or the `max` ceiling), so a
 * viral post's entire back-catalogue is never pulled — only what is recent
 * enough to still act on. This is what the polling reconciler reads.
 *
 * Note: comments hidden by Instagram's Hidden Words / spam filter may not be
 * returned by the Graph API at all. Disable that filter on the account to widen
 * results.
 */
export async function getRecentMediaComments(
  accessToken: string,
  mediaId: string,
  sinceMs: number,
  max = 800
): Promise<InstagramComment[]> {
  const results: InstagramComment[] = [];

  const first = new URL(`${instagramGraphBase()}/${mediaId}/comments`);
  first.searchParams.set("fields", "id,text,timestamp,from,replies{from}");
  first.searchParams.set("order", "reverse_chronological");
  first.searchParams.set("limit", "50");
  first.searchParams.set("access_token", accessToken);

  let nextUrl: string | null = first.toString();

  while (nextUrl !== null && results.length < max) {
    const page = await fetchCommentPage(nextUrl);
    const data = page.data ?? [];
    results.push(...data);

    // Newest-first, so once the last item on a page predates the window there
    // is nothing older worth fetching.
    const oldest = data[data.length - 1];
    if (oldest?.timestamp && Date.parse(oldest.timestamp) < sinceMs) break;
    nextUrl = page.paging?.next ?? null;
  }

  return results
    .filter((c) => !c.timestamp || Date.parse(c.timestamp) >= sinceMs)
    .slice(0, max);
}

type ActiveInstagramStory = { id: string; permalink?: string };
const ACTIVE_STORY_CACHE_MS = 30_000;
const MAX_STORY_CACHE_ACCOUNTS = 128;
const ownedStoryReads = new Map<string, {
  until: number;
  read: Promise<ActiveInstagramStory[]>;
}>();

/** Map Graph IDs to public Story permalinks using only media this account owns.
 * https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/stories/
 */
export function getActiveInstagramStories(
  accessToken: string,
  instagramId: string,
): Promise<ActiveInstagramStory[]> {
  const graphBase = instagramGraphBase();
  const key = `${graphBase}:${instagramId}`;
  const now = Date.now();
  const cached = ownedStoryReads.get(key);
  if (cached && cached.until > now) return cached.read;

  const url = new URL(`${graphBase}/${instagramId}/stories`);
  url.searchParams.set("fields", "id,permalink");
  url.searchParams.set("limit", "100");
  const read = fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8_000),
  }).then(handleResponse<{ data?: ActiveInstagramStory[] }>).then((result) => result.data ?? []);
  // Concurrent jobs share both a successful lookup and a brief cooldown on
  // failure. A failed lookup stays rejected so webhook jobs can retry it.
  ownedStoryReads.delete(key);
  ownedStoryReads.set(key, { until: now + ACTIVE_STORY_CACHE_MS, read });
  if (ownedStoryReads.size > MAX_STORY_CACHE_ACCOUNTS) {
    const oldest = ownedStoryReads.keys().next().value;
    if (oldest !== undefined) ownedStoryReads.delete(oldest);
  }
  return read;
}

// --- Direct message inbox (Conversations API) ---------------------------

export interface InstagramParticipant {
  id: string;
  username?: string;
}

export interface InstagramMessage {
  id: string;
  created_time?: string;
  message?: string;
  from?: InstagramParticipant;
  to?: { data: InstagramParticipant[] };
  story?: unknown;
  is_unsupported?: boolean;
}

export interface InstagramConversation {
  id: string;
  detailsUnavailable?: boolean;
  updated_time?: string;
  participants?: { data: InstagramParticipant[] };
  messages?: { data: InstagramMessage[] };
}

/**
 * Load up to 50 recent conversations. A single broken field expansion can make
 * Meta reject the entire page with code 1 (upstream issue #60). Halve only those
 * failing pages until the affected conversation is isolated, then retain its
 * basic metadata and advance using the OUTER conversation cursor.
 *
 * Healthy accounts still need just one request. Auth, permission, rate-limit,
 * transport and minimal-list failures remain visible rather than looking empty.
 */
export async function getConversations(
  accessToken: string,
  igUserId: string
): Promise<InstagramConversation[]> {
  const conversations: InstagramConversation[] = [];
  for await (const conversation of iterateConversations(accessToken, igUserId)) {
    conversations.push(conversation);
  }
  return conversations;
}

/** Yield previews as pages arrive, so a later page cannot block a recovered tap. */
export async function* iterateConversations(
  accessToken: string,
  igUserId: string,
  recovery?: {
    signal: AbortSignal;
    firstPageOnly?: boolean;
    includeMessageType?: boolean;
    includeButtonHistory?: boolean;
  },
): AsyncGenerator<InstagramConversation> {
  const messageFields = "message,from,created_time";
  const typedMessageFields = `${messageFields},story,is_unsupported`;
  const previewFields = `participants,updated_time,messages.limit(1){${recovery?.includeMessageType ? typedMessageFields : messageFields}}`;
  const historyFields = `participants,updated_time,messages.limit(5){${typedMessageFields}}`;
  type Page = {
    data?: InstagramConversation[];
    paging?: { next?: string; cursors?: { after?: string } };
  };
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let after: string | undefined;
  // Expanded pages of 50 can time out in the worker while the first item is
  // available quickly. Keep the normal inbox fast path and start recovery small.
  const recoverySignal = recovery?.signal;
  const maxPageSize = recoverySignal ? 8 : 50;
  let pageSize = recovery?.firstPageOnly ? 3 : recoverySignal ? 1 : maxPageSize;

  async function readPage(limit: number, requestedFields: string): Promise<Page> {
    // Never follow Meta's next URL: rebuild on our trusted host and carry the
    // token separately. A messages.paging cursor must never advance this list.
    const url = new URL(`${instagramGraphBase()}/${igUserId}/conversations`);
    url.searchParams.set("platform", "instagram");
    url.searchParams.set("fields", requestedFields);
    url.searchParams.set("limit", String(limit));
    if (after) url.searchParams.set("after", after);
    const pageTimeout = AbortSignal.timeout(10_000);
    return handleResponse<Page>(
      await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: recoverySignal ? AbortSignal.any([recoverySignal, pageTimeout]) : pageTimeout,
      })
    );
  }

  // Also bound cursor traversal in case Meta repeats data with changing cursors.
  for (let pages = 0; pages < 100 && seenIds.size < 50; pages++) {
    let limit = Math.min(pageSize, 50 - seenIds.size);
    let page: Page;
    let unavailable = false;
    let fields = recovery?.includeButtonHistory ? historyFields : previewFields;
    while (true) {
      try {
        page = await readPage(limit, fields);
        break;
      } catch (error) {
        const invalidExpansion = error instanceof MetaApiError && error.code === 1;
        const pageTimedOut = recoverySignal && !recoverySignal.aborted
          && error instanceof DOMException && error.name === "TimeoutError";
        if (!invalidExpansion && !pageTimedOut) throw error;
        if (fields === historyFields && !recoverySignal?.aborted) {
          fields = previewFields;
          continue;
        }
        if (limit > 1) {
          limit = Math.max(1, Math.floor(limit / 2));
          continue;
        }
        if (!invalidExpansion) throw error;
        // This exact cursor succeeds with id,updated_time in the reported case.
        // If even that fails, propagate the failure; do not skip unknown data.
        page = await readPage(1, "id,updated_time");
        unavailable = true;
        console.warn("[Conversations] Detail expansion unavailable", {
          code: error.code,
          subcode: error.subcode,
          trace: error.fbTraceId,
        });
        break;
      }
    }

    const rows = page.data ?? [];
    for (const row of rows) {
      if (seenIds.has(row.id)) continue;
      seenIds.add(row.id);
      yield unavailable ? { ...row, detailsUnavailable: true } : row;
      if (seenIds.size === 50) return;
    }
    if (recovery?.firstPageOnly || !page.paging?.next || rows.length === 0) return;
    const nextAfter = page.paging.cursors?.after;
    if (!nextAfter || seenCursors.has(nextAfter)) {
      throw new Error("Instagram conversation pagination did not advance");
    }
    seenCursors.add(nextAfter);
    after = nextAfter;
    // Stay small around failures; grow back towards the normal page size after
    // successful expansions. Consecutive bad entries cost two reads each.
    pageSize = unavailable ? 1 : Math.min(maxPageSize, limit * 2);
  }
  throw new Error("Instagram conversation pagination exceeded its safety limit");
}

/**
 * The messages in a conversation, with content. Meta only returns full details
 * for the 20 most recent messages, newest first.
 */
export async function getConversationMessages(
  accessToken: string,
  conversationId: string
): Promise<InstagramMessage[]> {
  const url = new URL(`${instagramGraphBase()}/${conversationId}`);
  url.searchParams.set("fields", "messages{id,created_time,from,to,message}");
  url.searchParams.set("access_token", accessToken);

  const response = await fetch(url.toString());
  const data = await handleResponse<{ messages?: { data: InstagramMessage[] } }>(
    response
  );
  return data.messages?.data ?? [];
}

function instagramAccountPath(instagramAccountId?: string) {
  if (usesFacebookGraph()) {
    if (!instagramAccountId) {
      throw new Error("Instagram account ID is required for Unified Login");
    }
    return instagramAccountId;
  }
  return "me";
}

export async function getAssignedInstagramAccounts(
  accessToken: string
): Promise<Array<{ id: string; username: string }>> {
  const url = new URL(`${facebookGraphBase()}/me/assigned_instagram_accounts`);
  url.searchParams.set("fields", "id,username");
  url.searchParams.set("limit", "100");
  url.searchParams.set("access_token", accessToken);
  const accounts = new Map<string, { id: string; username: string }>();
  const seenCursors = new Set<string>();

  // Meta paginates edges even when a page contains fewer items than `limit`.
  // Rebuild each request on our fixed Graph endpoint instead of following the
  // token-bearing `paging.next` URL returned by Meta.
  // https://developers.facebook.com/docs/graph-api/results/#paging
  for (let pageNumber = 0; pageNumber < 50; pageNumber += 1) {
    const response = await fetch(url.toString(), { cache: "no-store" });
    const page = await handleResponse<{
      data: Array<{ id: string; username: string }>;
      paging?: { next?: string; cursors?: { after?: string } };
    }>(response);
    for (const account of page.data) accounts.set(account.id, account);
    if (!page.paging?.next) return [...accounts.values()];

    let after = page.paging.cursors?.after;
    if (!after) {
      try {
        after = new URL(page.paging.next).searchParams.get("after") ?? undefined;
      } catch {
        // An unreadable next link must not make the account list look complete.
      }
    }
    if (!after || seenCursors.has(after)) {
      throw new Error("Instagram assigned-account pagination is incomplete");
    }
    seenCursors.add(after);
    url.searchParams.set("after", after);
  }
  throw new Error("Instagram assigned-account pagination exceeded its safety limit");
}

export interface AssignedInstagramAccountResolution {
  accounts: Array<{ id: string; username: string }>;
  attempts: number;
  clientBusinessId?: string;
  /** Which lookup found the account when the documented one came back empty. */
  source?: "assigned" | "pages" | "business";
  /** Non-secret diagnostics: granted scopes and per-lookup outcomes. */
  diagnostics?: {
    grantedPermissions: string[];
    lookups: Record<string, number | string>;
  };
}

type GraphAccount = { id: string; username: string };

/** GET a Graph path with the token; returns the JSON or an error code string. */
async function graphGet<T>(
  path: string,
  params: Record<string, string>,
  accessToken: string
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const url = new URL(`${facebookGraphBase()}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("access_token", accessToken);
  try {
    const response = await fetch(url.toString(), { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) {
      // Only Meta's error code, never the message or the request URL.
      return { ok: false, error: `error_${body?.error?.code ?? response.status}` };
    }
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

function uniqueAccounts(accounts: Array<GraphAccount | undefined>): GraphAccount[] {
  const byId = new Map<string, GraphAccount>();
  for (const account of accounts) if (account?.id) byId.set(account.id, account);
  return [...byId.values()];
}

/**
 * Unified Login can redirect before the selected assets are visible on the
 * system-user token. Retry only the empty-success response; Graph API errors
 * still fail immediately.
 *
 * In production the documented lookup stayed empty even though Business
 * Settings listed the Instagram account under the app's access, so when it is
 * empty we also try the account linked to the token's Pages and the accounts
 * owned by the client business, and record non-secret diagnostics. Every
 * candidate comes from assets this same token can read.
 *
 * Meta docs:
 * https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started#step-6-get-your-clients-ids
 * https://developers.facebook.com/docs/graph-api/reference/user/accounts/
 * https://developers.facebook.com/docs/marketing-api/reference/business/owned_instagram_accounts/
 */
export async function resolveAssignedInstagramAccounts(
  accessToken: string,
  options: { maxAttempts?: number; delayMs?: number } = {}
): Promise<AssignedInstagramAccountResolution> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const delayMs = Math.max(0, options.delayMs ?? 750);

  for (let attempts = 1; attempts <= maxAttempts; attempts += 1) {
    const accounts = await getAssignedInstagramAccounts(accessToken);
    if (accounts.length > 0) return { accounts, attempts, source: "assigned" };
    if (attempts < maxAttempts && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  const lookups: Record<string, number | string> = { assigned: 0 };

  const me = await graphGet<{ client_business_id?: string }>(
    "me",
    { fields: "client_business_id" },
    accessToken
  );
  const clientBusinessId = me.ok ? me.data.client_business_id : undefined;

  const permissions = await graphGet<{ data: Array<{ permission: string; status: string }> }>(
    "me/permissions",
    {},
    accessToken
  );
  const grantedPermissions = permissions.ok
    ? permissions.data.data.filter((p) => p.status === "granted").map((p) => p.permission)
    : [];
  if (!permissions.ok) lookups.permissions = permissions.error;

  const diagnostics = () => ({ grantedPermissions, lookups });

  const pages = await graphGet<{
    data: Array<{ instagram_business_account?: GraphAccount }>;
  }>("me/accounts", { fields: "instagram_business_account{id,username}" }, accessToken);
  if (pages.ok) {
    const accounts = uniqueAccounts(pages.data.data.map((page) => page.instagram_business_account));
    lookups.pages = accounts.length;
    if (accounts.length > 0) {
      return { accounts, attempts: maxAttempts, clientBusinessId, source: "pages", diagnostics: diagnostics() };
    }
  } else {
    lookups.pages = pages.error;
  }

  if (clientBusinessId) {
    const owned = await graphGet<{ data: GraphAccount[] }>(
      `${clientBusinessId}/owned_instagram_accounts`,
      { fields: "id,username" },
      accessToken
    );
    if (owned.ok) {
      const accounts = uniqueAccounts(owned.data.data);
      lookups.business = accounts.length;
      if (accounts.length > 0) {
        return { accounts, attempts: maxAttempts, clientBusinessId, source: "business", diagnostics: diagnostics() };
      }
    } else {
      lookups.business = owned.error;
    }
  }

  return { accounts: [], attempts: maxAttempts, clientBusinessId, diagnostics: diagnostics() };
}

export async function getUserInfo(
  accessToken: string,
  instagramAccountId?: string
): Promise<InstagramUser> {
  const url = new URL(
    `${instagramGraphBase()}/${instagramAccountPath(instagramAccountId)}`
  );
  url.searchParams.set(
    "fields",
    usesFacebookGraph()
      ? "id,username,name,profile_picture_url,followers_count"
      : "id,user_id,username,name,profile_picture_url,followers_count"
  );
  url.searchParams.set("access_token", accessToken);

  const response = await fetch(url.toString());
  return handleResponse<InstagramUser>(response);
}

const MEDIA_FIELDS =
  "id,caption,media_type,media_product_type,media_url,thumbnail_url,timestamp,permalink,like_count,comments_count";

// Instagram caps a single media page at 100 items.
const MEDIA_PAGE_SIZE = 100;

export async function getUserMedia(
  accessToken: string,
  instagramAccountId?: string,
  limit = 25
): Promise<InstagramMedia[]> {
  const url = new URL(
    `${instagramGraphBase()}/${instagramAccountPath(instagramAccountId)}/media`
  );
  url.searchParams.set("fields", MEDIA_FIELDS);
  url.searchParams.set("limit", limit.toString());
  url.searchParams.set("access_token", accessToken);

  const response = await fetch(url.toString());
  const data = await handleResponse<{ data: InstagramMedia[] }>(response);
  return data.data;
}

/**
 * Fetch media by following pagination cursors until `max` items are collected
 * or there are no more pages. Pass a large `max` for an "all time" view; the
 * cap is a safety ceiling so an account with thousands of posts can't spin
 * forever (and so downstream per-media insight calls stay bounded).
 */
export async function getAllUserMedia(
  accessToken: string,
  instagramAccountId?: string,
  max = 500
): Promise<InstagramMedia[]> {
  const results: InstagramMedia[] = [];

  const first = new URL(
    `${instagramGraphBase()}/${instagramAccountPath(instagramAccountId)}/media`
  );
  first.searchParams.set("fields", MEDIA_FIELDS);
  first.searchParams.set("limit", String(Math.min(MEDIA_PAGE_SIZE, max)));
  first.searchParams.set("access_token", accessToken);

  let nextUrl: string | null = first.toString();

  while (nextUrl !== null && results.length < max) {
    const response: Response = await fetch(nextUrl);
    const page = await handleResponse<{
      data: InstagramMedia[];
      paging?: { next?: string };
    }>(response);
    results.push(...page.data);
    nextUrl = page.paging?.next ?? null;
  }

  return results.slice(0, max);
}

/**
 * Fetch per-media insight metrics (views, reach, saved, shares, etc.).
 *
 * Requires the `instagram_business_manage_insights` permission — accounts
 * connected before that scope was requested will throw a PermissionError.
 * Metric validity varies by media type, so pass only metrics that apply to
 * the given media (e.g. `views` is not valid for image posts on some accounts).
 */
export async function getMediaInsights(
  accessToken: string,
  mediaId: string,
  metrics: string[]
): Promise<InstagramMediaInsights> {
  const url = new URL(`${instagramGraphBase()}/${mediaId}/insights`);
  url.searchParams.set("metric", metrics.join(","));
  url.searchParams.set("access_token", accessToken);

  const response = await fetch(url.toString());
  const data = await handleResponse<{
    data: Array<{ name: string; values: Array<{ value: number }> }>;
  }>(response);

  const result: InstagramMediaInsights = {};
  for (const entry of data.data) {
    result[entry.name as keyof InstagramMediaInsights] =
      entry.values?.[0]?.value ?? 0;
  }
  return result;
}

/** One day of net follower change, as reported by account insights. */
export interface FollowerCountPoint {
  /** ISO date (YYYY-MM-DD) the change is attributed to. */
  date: string;
  /** Net followers gained (or lost, if negative) that day. */
  delta: number;
}

// Instagram only retains ~30 days of account insights, and rejects windows
// wider than 30 days outright. Stay just inside the limit.
const FOLLOWER_INSIGHT_MAX_DAYS = 30;

/**
 * Fetch the daily net follower change for an account.
 *
 * Requires `instagram_business_manage_insights`. Note this metric is *not*
 * universally available: Instagram omits it for accounts under 100 followers
 * and it is unsupported on some account types. Callers must treat `null` as
 * "no series available" rather than an error — see the backfill in
 * `lib/reports/follower-history.ts`.
 *
 * Returns daily deltas, not running totals. Reconstruct absolute counts by
 * anchoring on a known `followers_count` and walking backwards.
 */
export async function getFollowerCountSeries(
  accessToken: string,
  instagramAccountId: string,
  days: number = FOLLOWER_INSIGHT_MAX_DAYS
): Promise<FollowerCountPoint[] | null> {
  const span = Math.min(Math.max(days, 1), FOLLOWER_INSIGHT_MAX_DAYS);
  const until = Math.floor(Date.now() / 1000);
  const since = until - (span - 1) * 86_400;

  const url = new URL(`${instagramGraphBase()}/${instagramAccountId}/insights`);
  url.searchParams.set("metric", "follower_count");
  url.searchParams.set("period", "day");
  url.searchParams.set("since", String(since));
  url.searchParams.set("until", String(until));
  url.searchParams.set("access_token", accessToken);

  try {
    const response = await fetch(url.toString());
    const data = await handleResponse<{
      data: Array<{
        name: string;
        values: Array<{ value: number; end_time?: string }>;
      }>;
    }>(response);

    const metric = data.data.find((d) => d.name === "follower_count");
    if (!metric?.values?.length) return null;

    return metric.values.map((v) => ({
      date: (v.end_time ?? new Date().toISOString()).slice(0, 10),
      delta: v.value ?? 0,
    }));
  } catch (err) {
    // A missing permission is a real signal the caller may want to surface;
    // anything else here means the metric is simply unavailable for this
    // account, which is not worth failing the whole dashboard over.
    if (err instanceof PermissionError) throw err;
    console.warn(
      "[Instagram] follower_count insights unavailable:",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export async function getLongLivedToken(
  shortLivedToken: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const url = new URL(`${legacyInstagramGraphBase()}/access_token`);
  url.searchParams.set("grant_type", "ig_exchange_token");
  url.searchParams.set("client_secret", requireEnv("INSTAGRAM_APP_SECRET"));
  url.searchParams.set("access_token", shortLivedToken);

  const response = await fetch(url.toString());
  const data = await handleResponse<TokenResponse>(response);

  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 5184000,
  };
}

export async function refreshLongLivedToken(
  longLivedToken: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const url = new URL(`${legacyInstagramGraphBase()}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", longLivedToken);

  const response = await fetch(url.toString());
  const data = await handleResponse<TokenResponse>(response);

  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 5184000,
  };
}

/**
 * IG User fields for comments, inbound DMs, reveal buttons and read fallback.
 * https://developers.facebook.com/docs/graph-api/webhooks/reference/instagram/
 * Official IGUser.SubscribedFields and POST /subscribed_apps schema:
 * https://github.com/meta/facebook-python-business-sdk/blob/main/facebook_business/adobjects/iguser.py
 * These are IG User fields, not Facebook Page subscription fields.
 */
export async function subscribeInstagramAccountToWebhooks(
  instagramAccountId: string,
  accessToken: string
): Promise<{ success: boolean }> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/subscribed_apps`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        subscribed_fields: ["comments", "messages", "messaging_postbacks", "messaging_seen"],
      }),
    }
  );

  return handleResponse(response);
}

/**
 * Reads back the webhook fields Meta holds for this IG User, so the effective
 * subscription can be compared with what the connection requested.
 * GET /{ig-user-id}/subscribed_apps — official IGUser schema:
 * https://github.com/facebook/facebook-python-business-sdk/blob/main/facebook_business/adobjects/iguser.py
 * https://developers.facebook.com/documentation/instagram-platform/webhooks/setup
 */
export async function getInstagramAccountWebhookFields(
  instagramAccountId: string,
  accessToken: string
): Promise<string[]> {
  const response = await fetch(
    `${instagramGraphBase()}/${instagramAccountId}/subscribed_apps`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = await handleResponse<{
    data?: Array<{ subscribed_fields?: unknown }>;
  }>(response);
  const fields = new Set<string>();
  for (const app of data.data ?? []) {
    if (!Array.isArray(app.subscribed_fields)) continue;
    for (const field of app.subscribed_fields) {
      if (typeof field === "string") fields.add(field);
    }
  }
  return [...fields].sort();
}

export async function debugToken(inputToken: string, accessToken: string) {
  const url = new URL(`${facebookGraphBase()}/debug_token`);
  url.searchParams.set("input_token", inputToken);
  url.searchParams.set("access_token", accessToken);
  const response = await fetch(url.toString());
  return handleResponse(response);
}
