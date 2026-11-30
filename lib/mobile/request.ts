import "server-only";
import { headers } from "next/headers";
import { mobileEnabled, mobileSessionToken } from "./session";

/** A mobile workspace header is an assertion about the server-selected tenant. */
export async function matchesMobileWorkspace(workspaceId: string) {
  if (!mobileEnabled()) return true;
  const requestHeaders = await headers();
  if (!mobileSessionToken(requestHeaders.get("authorization"))) return true;
  const expected = requestHeaders.get("x-cria-workspace-id");
  return expected === null || expected === workspaceId;
}
