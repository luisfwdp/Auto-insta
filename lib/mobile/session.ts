import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { getRateLimitRedis } from "@/lib/api/rate-limit-store";

export const MOBILE_NO_STORE = { "Cache-Control": "private, no-store" };
export const MOBILE_CODE = /^[A-Za-z0-9_-]{43}$/;
export const MOBILE_TOKEN_PREFIX = "pingmobile.";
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
  return `ping-mobile:code:v1:${mobileChallenge(`${code}.${challenge}`)}`;
}

export async function issueMobileCode(userId: string, challenge: string) {
  const code = randomBytes(32).toString("base64url");
  const redis = await getRateLimitRedis();
  await redis.set(codeKey(code, challenge), userId, "EX", 120);
  return code;
}

export async function exchangeMobileCode(code: string, verifier: string) {
  const redis = await getRateLimitRedis();
  const userId = await redis.getdel(codeKey(code, mobileChallenge(verifier)));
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
