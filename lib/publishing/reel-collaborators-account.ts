import "server-only";
import { usesFacebookGraph } from "@/lib/env";

export function canInviteReelCollaborators(provider: string) {
  return provider === "META" && usesFacebookGraph();
}

export function reelCollaborationAccountError(account: { provider: string; username: string }, collaborators?: readonly string[]) {
  if (!collaborators?.length) return;
  if (!canInviteReelCollaborators(account.provider)) return "Reel collaborators require a Meta connection through Facebook Login";
  if (collaborators.includes(account.username.toLowerCase())) return "The publishing account cannot invite itself as a collaborator";
}
