import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { EMAIL_PROVIDER_ID, signIn } from "@/lib/auth";
import { checkMagicLinkRateLimit } from "@/lib/api/auth-rate-limit";
import { requestLimitResponse } from "@/lib/api/request-rate-limit";
import { requestIp } from "@/lib/api/request-ip";
import { readBillingJson } from "@/lib/billing/http";
import { getBaseUrl, isEmailAllowedToSignIn } from "@/lib/env";
import { MOBILE_CODE, MOBILE_NO_STORE, mobileEnabled } from "@/lib/mobile/session";

const login = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  challenge: z.string().regex(MOBILE_CODE),
  variant: z.enum(["development", "preview", "production"]),
}).strict();

export async function POST(request: NextRequest) {
  const response = (status: number) => NextResponse.json({ success: status === 202 },
    { status, headers: MOBILE_NO_STORE });
  if (!mobileEnabled()) return response(404);
  const denied = await requestLimitResponse("authRequest", requestIp(request.headers));
  if (denied) return denied;
  const input = login.safeParse(await readBillingJson(request).catch(() => null));
  if (!input.success) return response(400);
  const { email, challenge, variant } = input.data;
  try {
    const limit = await checkMagicLinkRateLimit({ headers: request.headers, email });
    if (!limit.allowed || !isEmailAllowedToSignIn(email)) return response(202);

    const callback = new URL("/api/mobile/auth/complete", getBaseUrl());
    callback.searchParams.set("challenge", challenge);
    callback.searchParams.set("variant", variant);
    await signIn(EMAIL_PROVIDER_ID, { email, redirect: false, redirectTo: callback.toString() });
  } catch {
    // Keep account eligibility and email delivery details private.
    return response(202);
  }
  return response(202);
}
