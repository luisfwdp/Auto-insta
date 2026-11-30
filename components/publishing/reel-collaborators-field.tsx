"use client";

import { useId } from "react";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import { MAX_REEL_COLLABORATORS, reelCollaboratorsSchema } from "@/lib/publishing/reel-collaborators";
import styles from "./publishing.module.css";
import type { InstagramAccountOption } from "./types";

type CollaborationError = Extract<MessageKey,
  | "Enter up to {count} different Instagram usernames."
  | "The publishing account cannot invite itself."
  | "Collaborators require Facebook Login."
  | "Trial Reels cannot include collaborators."
>;

export function validateCollaboratorInput(value: string, account?: InstagramAccountOption, trial = false): {
  names?: string[];
  error?: CollaborationError;
} {
  if (!value.trim()) return {};
  if (trial) return { error: "Trial Reels cannot include collaborators." };
  if (!account?.canInviteReelCollaborators) return { error: "Collaborators require Facebook Login." };
  const result = reelCollaboratorsSchema.safeParse(value.trim().split(/[,\s]+/).filter(Boolean));
  if (!result.success) return { error: "Enter up to {count} different Instagram usernames." };
  if (result.data.includes(account.username.toLowerCase())) return { error: "The publishing account cannot invite itself." };
  return { names: result.data };
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  error?: CollaborationError;
  disabled?: boolean;
  batch?: boolean;
}

export default function ReelCollaboratorsField({ value, onChange, error, disabled, batch }: Props) {
  const { t } = useI18n();
  const hintId = useId();
  const errorId = useId();
  return <label className={styles.field}>
    {t("Reel collaborators")}
    <input className={styles.control} value={value} onChange={event => onChange(event.target.value)}
      placeholder="@perfil1, @perfil2" autoComplete="off" spellCheck={false} autoCapitalize="none"
      maxLength={MAX_REEL_COLLABORATORS * 33} disabled={disabled}
      aria-invalid={error ? true : undefined} aria-describedby={error ? `${hintId} ${errorId}` : hintId} />
    <small id={hintId} className={styles.muted}>{t(
      batch ? "Up to {count} profiles per Reel. Each person accepts the invite on Instagram."
        : "Separate up to {count} usernames with commas. Each person accepts the invite on Instagram.",
      { count: MAX_REEL_COLLABORATORS },
    )}</small>
    {error && <small id={errorId} className={styles.danger}>{error === "Enter up to {count} different Instagram usernames."
      ? t(error, { count: MAX_REEL_COLLABORATORS }) : t(error)}</small>}
  </label>;
}
