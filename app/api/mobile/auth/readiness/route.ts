import { NextResponse, type NextRequest } from "next/server";
import { requestIp } from "@/lib/api/request-ip";
import { requestLimitResponse } from "@/lib/api/request-rate-limit";
import { prisma } from "@/lib/db/client";
import { hasEligibleSignInAudience, requiresSignInAllowlist } from "@/lib/env";
import { MOBILE_NO_STORE, mobileEnabled } from "@/lib/mobile/session";

function response(status: number, data?: object) {
  return NextResponse.json({ success: status === 200, ...(data && { data }) },
    { status, headers: MOBILE_NO_STORE });
}

async function hasAuthSchema(): Promise<boolean> {
  try {
    const [result] = await prisma.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('"User"') IS NOT NULL
        AND to_regclass('"Session"') IS NOT NULL
        AND to_regclass('"VerificationToken"') IS NOT NULL
        AND to_regclass('"Workspace"') IS NOT NULL
        AND to_regclass('"WorkspaceMember"') IS NOT NULL AS ready
    `;
    return result?.ready === true;
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  if (!mobileEnabled()) return response(404);
  // The build specifies the origin that will be embedded in the app.
  const origin = request.headers.get("origin") ?? request.nextUrl.origin;
  const callbackUrl = URL.parse(process.env.NEXTAUTH_URL ?? "");
  const authJsUrl = URL.parse(process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? "");
  const restrictedAudience = requiresSignInAllowlist();
  const checks = {
    callback: Boolean(callbackUrl && authJsUrl?.href === callbackUrl.href && callbackUrl.origin === origin &&
      ["http:", "https:"].includes(callbackUrl.protocol) && callbackUrl.pathname === "/" &&
      !callbackUrl.username && !callbackUrl.password && !callbackUrl.search && !callbackUrl.hash &&
      (process.env.NEXTAUTH_SECRET?.trim().length ?? 0) >= 16),
    mail: Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()),
    audience: hasEligibleSignInAudience(),
  };
  if (Object.values(checks).includes(false)) return response(503, { ...checks, restrictedAudience, schema: null });

  const denied = await requestLimitResponse("authReadiness", requestIp(request.headers));
  if (denied) return denied;
  const schema = await hasAuthSchema();
  return response(schema ? 200 : 503, { ...checks, restrictedAudience, schema });
}
