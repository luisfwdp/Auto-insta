/**
 * BullMQ Queue Client
 *
 * Provides the DM processing queue and Redis connection for BullMQ.
 */

import { Queue } from "bullmq";
import Redis, { type RedisOptions } from "ioredis";
import { isIP } from "node:net";

let connection: Redis | null = null;

export function redisOptionsFromUrl(rawUrl: string): RedisOptions {
  const parsed = new URL(rawUrl);
  const secure = parsed.protocol === "rediss:" || parsed.protocol === "valkeys:";
  if (!secure && parsed.protocol !== "redis:") {
    throw new Error("REDIS_URL must use redis://, rediss:// or valkeys://");
  }

  const host = parsed.hostname.replace(/^\[(.+)\]$/, "$1");
  const database = parsed.pathname.replace(/^\//, "");
  const databaseNumber = database ? Number(database) : undefined;
  if (databaseNumber !== undefined && (!Number.isInteger(databaseNumber) || databaseNumber < 0)) {
    throw new Error("REDIS_URL database must be a non-negative integer");
  }
  const family = parsed.searchParams.get("family");
  return {
    host,
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(databaseNumber !== undefined ? { db: databaseNumber } : {}),
    ...(family === "4" || family === "6" ? { family: Number(family) } : {}),
    ...(secure ? { tls: isIP(host) ? {} : { servername: host } } : {}),
    maxRetriesPerRequest: null, // Required by BullMQ
  };
}

export function getRedisConnection(): Redis {
  if (!connection) {
    connection = new Redis(redisOptionsFromUrl(process.env.REDIS_URL!));
  }
  return connection;
}

// ─── DM Queue ───────────────────────────────────────────────────────────────────

export type CommentSource = "WEBHOOK" | "POLLING";

export interface ProcessCommentJob {
  accountConnectionId?: string;
  instagramAccountId: string;
  commentId: string;
  commentText: string;
  commenterId: string;
  commenterName?: string;
  mediaId: string;
  // Set when the comment came from an ad: the organic post the ad was made
  // from. Campaigns are bound to that post, so both ids have to be matched.
  originalMediaId?: string;
  requeueAttempt?: number;
  // Which path enqueued this comment. It is not copied to ProcessedComment or
  // used for reconciliation dedup.
  source?: CommentSource;
}

// Delivered when a user taps an opening DM's button — carries the reveal target.
export interface ProcessPostbackJob {
  accountConnectionId?: string;
  instagramAccountId: string;
  userId: string;
  payload: string;
  mid?: string;
  tapTimeSeconds?: number;
  fallback?: boolean;
  // Set on the delayed second pass of a follow-gate check. Instagram does not
  // report a brand-new follow immediately, so the first `false` is re-checked
  // later instead of rejecting the tap outright.
  followRecheck?: boolean;
  // How many delayed re-checks have run, counting this one. Absent on jobs
  // queued before re-checks were counted, where `followRecheck` meant one.
  followRecheckAttempt?: number;
}

// Scheduled after the link is delivered, to send the appreciation follow-up.
// Enqueued with a delay (followUpDelayMinutes) so it can fire later, not just
// immediately.
export interface ProcessFollowUpJob {
  accountConnectionId?: string;
  instagramAccountId: string;
  userId: string;
  automationId: string;
  commenterName?: string | null;
}

// An inbound DM from a user. Campaigns with `dmTriggerEnabled` whose keywords
// match the text reply to the sender.
export interface ProcessMessageJob {
  accountConnectionId?: string;
  instagramAccountId: string;
  messageId: string;
  messageText: string;
  senderId: string;
  storyId?: string;
  messageSentAt?: number;
  recoveredFromConversation?: boolean;
}

export type DmQueueJob =
  | ProcessCommentJob
  | ProcessPostbackJob
  | ProcessFollowUpJob
  | ProcessMessageJob;

export const POSTBACK_JOB_NAME = "process-postback";
export const FOLLOWUP_JOB_NAME = "process-followup";
export const MESSAGE_JOB_NAME = "process-message";
export const RECENT_BUTTON_PROMPT_SECONDS = 10 * 60;

export function recentButtonPromptKey(accountConnectionId: string) {
  return `button_tap_recent_prompt:${accountConnectionId}`;
}

let dmQueue: Queue<DmQueueJob> | null = null;

export function getDMQueue(): Queue<DmQueueJob> {
  if (!dmQueue) {
    dmQueue = new Queue<DmQueueJob>("dm-processing", {
      connection: getRedisConnection(),
      defaultJobOptions: {
        removeOnComplete: { count: 1000 }, // Keep last 1000 completed jobs
        // Clear failed jobs shortly after they exhaust retries. Job ids are
        // deterministic (comment_<acct>_<id>), so a retained failed job would
        // block the polling reconciler from ever retrying that comment. Clearing
        // them lets a later sweep re-enqueue and try again once a transient
        // failure (e.g. an Instagram rate-limit window) has passed. Failure
        // detail is still preserved in DmLog.
        removeOnFail: { age: 300, count: 2000 },
        attempts: 3,
        backoff: {
          type: "custom",
        },
      },
    });
  }
  return dmQueue;
}
