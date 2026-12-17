import { createHmac, timingSafeEqual } from "node:crypto";
import { getBaseUrl } from "@/lib/env";
import { escapeHtml } from "./send";

/**
 * Unsubscribe links for operator announcements. The link carries the user id
 * and an HMAC of it, so it works without a session and cannot be forged or
 * used to unsubscribe someone else. Transactional email (login link, welcome,
 * trial notices) is not affected.
 *
 * One-click header: https://datatracker.ietf.org/doc/html/rfc8058
 */
function secret(env: NodeJS.ProcessEnv = process.env) {
  const value = env.NEXTAUTH_SECRET?.trim();
  if (!value) throw new Error("NEXTAUTH_SECRET is required to sign unsubscribe links");
  return value;
}

export function unsubscribeToken(userId: string, env: NodeJS.ProcessEnv = process.env) {
  return createHmac("sha256", secret(env)).update(`announcements-unsubscribe:${userId}`).digest("base64url");
}

export function verifyUnsubscribeToken(userId: string, token: string, env: NodeJS.ProcessEnv = process.env) {
  if (!userId || !token) return false;
  const expected = Buffer.from(unsubscribeToken(userId, env));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(userId: string) {
  const url = new URL("/unsubscribe", getBaseUrl());
  url.searchParams.set("u", userId);
  url.searchParams.set("t", unsubscribeToken(userId));
  return url.toString();
}

export function unsubscribeHeaders(url: string) {
  return { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

export function unsubscribeFooter(url: string) {
  const note = "Você recebe este e-mail porque tem uma conta no PING CHAT. Para não receber mais comunicados:";
  return {
    text: `--\n${note} ${url}`,
    html: `<hr><p style="font-size:12px;color:#555">${escapeHtml(note)} <a href="${escapeHtml(url)}">cancelar comunicados</a>.</p>`,
  };
}
