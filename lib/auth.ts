import "server-only";
import { headers } from "next/headers";
import { getMobileIdentity, MOBILE_TOKEN_PREFIX, mobileEnabled, mobileSessionToken } from "@/lib/mobile/session";
import { matchesMobileWorkspace } from "@/lib/mobile/request";
import NextAuth, { type NextAuthConfig } from "next-auth";
import Resend from "next-auth/providers/resend";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/db/client";
import { ensureWorkspaceForUser, getPrimaryWorkspace } from "@/lib/workspace";
import { getBaseUrl, isEmailAllowedToSignIn } from "@/lib/env";
import { mobileEmailConfirmationUrl } from "@/lib/mobile/email-confirmation";
import { sendWelcomeEmail } from "@/lib/email/welcome";

type AdapterPrismaClient = Parameters<typeof PrismaAdapter>[0];

const emailFrom = process.env.EMAIL_FROM ?? "PING CHAT <login@example.com>";
export const EMAIL_PROVIDER_ID = "resend";
const emailProvider = Resend({
  apiKey: process.env.RESEND_API_KEY ?? "missing-resend-api-key",
  from: emailFrom,
});

const adapter = PrismaAdapter(prisma as unknown as AdapterPrismaClient);
const getWebSession = adapter.getSessionAndUser;
const deleteWebSession = adapter.deleteSession;

export const authConfig = {
  adapter: {
    ...adapter,
    // The database holds a mobile digest, which must never work as a web cookie.
    getSessionAndUser: (token) => token.startsWith(MOBILE_TOKEN_PREFIX) ? Promise.resolve(null) : getWebSession!(token),
    deleteSession: (token) => token.startsWith(MOBILE_TOKEN_PREFIX) ? Promise.resolve(null) : deleteWebSession!(token),
  },
  providers: [
    {
      ...emailProvider,
      sendVerificationRequest: (params) => emailProvider.sendVerificationRequest({
        ...params,
        url: mobileEmailConfirmationUrl(params.url, getBaseUrl()),
      }),
    },
  ],
  callbacks: {
    // Runs before the magic link is sent, so a blocked address never receives
    // one, and again when the link is verified.
    async signIn({ user }) {
      return isEmailAllowedToSignIn(user?.email);
    },
    async session({ session, user }) {
      // Database sessions include a bearer token and internal adapter fields.
      // This callback is also returned by /api/auth/session: expose a DTO only.
      return {
        expires: new Date(session.expires).toISOString(),
        user: {
          id: user.id,
          name: user.name ?? null,
          email: user.email ?? null,
          image: user.image ?? null,
        },
      };
    },
  },
  events: {
    async createUser({ user }) {
      if (user.id) {
        await ensureWorkspaceForUser(user.id, user.email);
      }
      await sendWelcomeEmail(user.email);
    },
  },
  pages: {
    signIn: "/login",
    verifyRequest: "/verify-request",
  },
  session: {
    strategy: "database",
  },
  trustHost: true,
  secret: process.env.NEXTAUTH_SECRET,
} satisfies NextAuthConfig;

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);

export async function getCurrentUserId(): Promise<string | null> {
  const authorization = mobileEnabled() ? (await headers()).get("authorization") : null;
  if (authorization?.startsWith(`Bearer ${MOBILE_TOKEN_PREFIX}`)) {
    const token = mobileSessionToken(authorization);
    return token ? (await getMobileIdentity(token))?.id ?? null : null;
  }
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function getCurrentWorkspaceId(): Promise<string | null> {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const workspace = await getPrimaryWorkspace(userId);
  if (workspace) return await matchesMobileWorkspace(workspace.id) ? workspace.id : null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  const createdWorkspace = await ensureWorkspaceForUser(userId, user?.email);
  return await matchesMobileWorkspace(createdWorkspace.id) ? createdWorkspace.id : null;
}
