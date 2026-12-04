import { NextResponse, type NextRequest } from "next/server";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { isBillingEnabled } from "@/lib/billing/trial";
import { isInstanceOperator } from "@/lib/env";
import { MOBILE_NO_STORE, getMobileIdentity, mobileEnabled, mobileSessionToken, revokeMobileSession } from "@/lib/mobile/session";

function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: MOBILE_NO_STORE });
}

export async function GET(request: NextRequest) {
  if (!mobileEnabled()) return json({ success: false }, 404);
  const token = mobileSessionToken(request.headers.get("authorization"));
  const user = token && await getMobileIdentity(token);
  if (!user) return json({ success: false }, 401);
  const context = await getCurrentWorkspaceContext();
  if (!context) return json({ success: false }, 401);
  return json({
    success: true,
    data: { user, workspace: { id: context.workspaceId, name: context.workspace.name, role: context.role },
      billingEnabled: isBillingEnabled(), operator: isInstanceOperator(user.email) },
  });
}

export async function DELETE(request: NextRequest) {
  if (!mobileEnabled()) return json({ success: false }, 404);
  const token = mobileSessionToken(request.headers.get("authorization"));
  if (!token) return json({ success: false }, 401);
  await revokeMobileSession(token);
  return json({ success: true, data: null });
}
