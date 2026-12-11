import { z } from "zod";

const HEX_32_BYTE = /^[a-f0-9]{64}$/i;

function readEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} environment variable is required`);
  }
  return value;
}

export function requireEnv(name: string): string {
  return readEnv(name);
}

export function getBaseUrl(): string {
  return process.env.NEXTAUTH_URL ?? "http://localhost:3000";
}

export function getEncryptionKeyHex(): string {
  const value = readEnv("ENCRYPTION_KEY");
  if (!HEX_32_BYTE.test(value)) {
    throw new Error("ENCRYPTION_KEY must be a 32-byte hex string");
  }
  return value;
}

// Env vars that must be present before an Instagram OAuth round trip can even
// start. Checked up front so a self-hoster with a half-filled .env gets the
// variable names back instead of an unhandled throw from requireEnv().
const INSTAGRAM_OAUTH_ENV = [
  "INSTAGRAM_APP_ID",
  "INSTAGRAM_APP_SECRET",
  "ENCRYPTION_KEY",
  "NEXTAUTH_SECRET",
] as const;

export function getMissingInstagramOAuthEnv(): string[] {
  const required = [
    ...INSTAGRAM_OAUTH_ENV,
    ...(getInstagramLoginMode() === "unified"
      ? (["INSTAGRAM_CONFIG_ID"] as const)
      : []),
  ];
  return required.filter((name) => {
    const value = process.env[name];
    if (!value) return true;
    // A malformed key fails later inside encryptToken, after the user has
    // already round-tripped through Meta — catch the bad format here instead.
    return name === "ENCRYPTION_KEY" && !HEX_32_BYTE.test(value);
  });
}

export type InstagramLoginMode = "legacy" | "unified" | "facebook";

/**
 * legacy   Instagram Login (graph.instagram.com)
 * unified  Facebook Login for Business with a login configuration (config_id)
 * facebook Instagram API with Facebook Login, permissions requested by scope
 */
export function getInstagramLoginMode(): InstagramLoginMode {
  const mode = process.env.INSTAGRAM_LOGIN_MODE?.trim().toLowerCase();
  return mode === "unified" || mode === "facebook" ? mode : "legacy";
}

/** Both Facebook-based modes call graph.facebook.com with the account id in the path. */
export function usesFacebookGraph(): boolean {
  return getInstagramLoginMode() !== "legacy";
}

export function getMetaGraphApiVersion(): string {
  return process.env.META_GRAPH_API_VERSION ?? "v25.0";
}

/**
 * The public demo, and the only host where sign-in is blocked. This repo is
 * something other people clone and deploy; a self-hoster's own domain must
 * never match this and must never be blocked from logging in — that's the
 * entire point of self-hosting. Keep this in sync with
 * components/demo-notice.tsx, which uses the same host for its banner.
 */
export const DEMO_HOST = "openreply.diwen.dev";

/**
 * True when the current request is hitting the public demo host. Sign-in is
 * blocked there so the demo can't be mistaken for a real account — anyone who
 * wants an account instead clones the repo and runs their own instance.
 *
 * Reads the incoming Host header rather than NEXTAUTH_URL/an env flag, so a
 * self-hosted deployment never accidentally inherits demo behavior just
 * because it copied an env var from this repo.
 */
export async function isPublicDemoHost(): Promise<boolean> {
  const { headers } = await import("next/headers");
  const host = (await headers()).get("host") ?? "";
  return host.split(":")[0].toLowerCase() === DEMO_HOST;
}

/**
 * Optional sign-in allowlist.
 *
 * A self-hosted instance on a public domain is open to signup: the email
 * provider creates an account for whoever asks for a magic link, and that
 * account gets its own workspace. ALLOWED_EMAILS closes it to a comma-separated
 * list of addresses. Left unset, sign-in behaves exactly as before, so an
 * existing deployment is unaffected.
 *
 * ALLOWED_EMAILS_REQUIRED=true makes the allowlist fail closed: an empty or
 * missing ALLOWED_EMAILS then lets nobody in, so a deployment whose list was
 * forgotten or wiped is locked instead of open to anyone.
 */
function allowedSignInEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function requiresSignInAllowlist(): boolean {
  return process.env.ALLOWED_EMAILS_REQUIRED?.trim().toLowerCase() === "true";
}

export function isEmailAllowedToSignIn(email: string | null | undefined): boolean {
  const allowed = allowedSignInEmails();

  if (allowed.length === 0) {
    return !requiresSignInAllowlist();
  }
  if (!email) return false;
  return allowed.includes(email.toLowerCase());
}

export function hasEligibleSignInAudience(): boolean {
  const allowed = allowedSignInEmails();
  if (allowed.length === 0) return !requiresSignInAllowlist();
  const email = z.email().max(254);
  return allowed.some((address) => email.safeParse(address).success);
}

/**
 * Whether this person runs the instance itself, as opposed to belonging to one
 * of its workspaces. Operators see instance-wide diagnostics (worker alerts and
 * events not tied to a workspace), which can mention other workspaces.
 *
 * OPERATOR_EMAILS is a comma-separated, case-insensitive list. Unset or
 * empty, nobody is an operator: instance-wide events stay hidden from every
 * workspace, so a missing setting never shows one client another's data.
 */
export function isInstanceOperator(email: string | null | undefined): boolean {
  const operators = (process.env.OPERATOR_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  if (operators.length === 0 || !email) return false;
  return operators.includes(email.toLowerCase());
}

export const serverEnvSchema = z.object({
  NEXTAUTH_URL: z.string().url(),
  NEXTAUTH_SECRET: z.string().min(16),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  ENCRYPTION_KEY: z.string().regex(HEX_32_BYTE),
});

export function validateCoreEnv() {
  return serverEnvSchema.parse(process.env);
}
