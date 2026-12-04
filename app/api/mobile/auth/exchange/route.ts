import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requestLimitResponse } from "@/lib/api/request-rate-limit";
import { requestIp } from "@/lib/api/request-ip";
import { readBillingJson } from "@/lib/billing/http";
import { MOBILE_CODE, MOBILE_NO_STORE, exchangeMobileCode, mobileEnabled } from "@/lib/mobile/session";

const exchange = z.object({ code: z.string().regex(MOBILE_CODE), verifier: z.string().regex(MOBILE_CODE) }).strict();

export async function POST(request: NextRequest) {
  const failure = (status: number) => NextResponse.json({ success: false },
    { status, headers: MOBILE_NO_STORE });
  if (!mobileEnabled()) return failure(404);
  const denied = await requestLimitResponse("authVerify", requestIp(request.headers));
  if (denied) return denied;
  const input = exchange.safeParse(await readBillingJson(request).catch(() => null));
  if (!input.success) return failure(400);
  try {
    const data = await exchangeMobileCode(input.data.code, input.data.verifier);
    return data ? NextResponse.json({ success: true, data }, { headers: MOBILE_NO_STORE }) : failure(401);
  } catch {
    return failure(503);
  }
}
