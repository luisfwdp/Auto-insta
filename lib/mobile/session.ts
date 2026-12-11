import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { getRateLimitRedis } from "@/lib/api/rate-limit-store";
import { MOBILE_CODE, MOBILE_TOKEN_PREFIX, type MobileLoginVariant } from "./login-contract";

export { MOBILE_CODE, MOBILE_TOKEN_PREFIX } from "./login-contract";

export const MOBILE_NO_STORE = { "Cache-Control": "private, no-store" };
const SESSION_AGE = 30 * 24 * 60 * 60 * 1000;

export function mobileEnabled() {
  return process.env.PING_CHAT_MOBILE_ENABLED === "true";
}

export function mobileSessionToken(authorization: string | null) {
  if (!authorization?.startsWith(`Bearer ${MOBILE_TOKEN_PREFIX}`)) return null;
  const token = authorization.slice(`Bearer ${MOBILE_TOKEN_PREFIX}`.length);
  return MOBILE_CODE.test(token) ? token : null;
}

function sessionFingerprint(token: string) {
  return MOBILE_TOKEN_PREFIX + createHash("sha256").update(token).digest("hex");
}

export function mobileChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

function codeKey(code: string, challenge: string) {
  return `${attemptSlot(challenge)}:code:v2:${mobileChallenge(`${code}.${challenge}`)}`;
}

const ATTEMPT_AGE_SECONDS = 24 * 60 * 60;
const HANDOFF_AGE_SECONDS = 120;

// The attempt travels in the email callback only. Redis stores a keyed digest
// of the address, device challenge and app variant instead of the email.
function attemptSlot(challenge: string) {
  return `ping-mobile:{${mobileChallenge(challenge)}}`;
}

function attemptKey(attempt: string, challenge: string) {
  return `${attemptSlot(challenge)}:attempt:v2:${mobileChallenge(attempt)}`;
}

function attemptBinding(email: string, challenge: string, variant: MobileLoginVariant) {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Mobile login unavailable");
  return createHmac("sha256", secret)
    .update(JSON.stringify([email.trim().toLowerCase(), challenge, variant])).digest("hex");
}

export async function beginMobileLogin(email: string, challenge: string, variant: MobileLoginVariant) {
  const attempt = randomBytes(32).toString("base64url");
  const redis = await getRateLimitRedis();
  const result = await redis.set(attemptKey(attempt, challenge), attemptBinding(email, challenge, variant), "EX", ATTEMPT_AGE_SECONDS, "NX");
  if (result !== "OK") throw new Error("Mobile login unavailable");
  return attempt;
}

// A verified browser can recover the same code after a reload. Concurrent
// callbacks cannot issue a replacement or extend the already-issued code's TTL.
const ISSUE_ONCE = `
local saved = redis.call("GET", KEYS[1])
if not saved then return false end
if saved == ARGV[1] then
  redis.call("SET", KEYS[2], ARGV[3], "EX", ARGV[4])
  redis.call("SET", KEYS[1], ARGV[1] .. ":" .. ARGV[2], "EX", ARGV[4])
  return ARGV[2]
end
local prefix = ARGV[1] .. ":"
if string.sub(saved, 1, string.len(prefix)) == prefix then
  return string.sub(saved, string.len(prefix) + 1)
end
return false
`;

export async function issueMobileCode(user: { id: string; email: string }, attempt: string, challenge: string, variant: MobileLoginVariant) {
  const code = randomBytes(32).toString("base64url");
  const redis = await getRateLimitRedis();
  const result = await redis.eval(ISSUE_ONCE, 2, attemptKey(attempt, challenge), codeKey(code, challenge),
    attemptBinding(user.email, challenge, variant), code, user.id, HANDOFF_AGE_SECONDS);
  return typeof result === "string" && MOBILE_CODE.test(result) ? result : null;
}

export async function exchangeMobileCode(code: string, verifier: string) {
  const redis = await getRateLimitRedis();
  const challenge = mobileChallenge(verifier);
  const userId = await redis.getdel(codeKey(code, challenge)) ??
    await redis.getdel(`ping-mobile:code:v1:${mobileChallenge(`${code}.${challenge}`)}`);
  if (!userId) return null;
  const secret = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_AGE);
  await prisma.session.create({
    data: { userId, expires, sessionToken: sessionFingerprint(secret) },
    select: { id: true },
  });
  return { token: MOBILE_TOKEN_PREFIX + secret, expires: expires.toISOString() };
}

export async function getMobileIdentity(token: string) {
  if (!mobileEnabled()) return null;
  const session = await prisma.session.findUnique({
    where: { sessionToken: sessionFingerprint(token) },
    select: { expires: true, user: { select: { id: true, email: true, name: true } } },
  });
  return session && session.expires.getTime() > Date.now() ? session.user : null;
}

export async function revokeMobileSession(token: string) {
  await prisma.session.deleteMany({ where: { sessionToken: sessionFingerprint(token) } });
}
