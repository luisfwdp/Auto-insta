"use client";

import { useState } from "react";
import styles from "./guide.module.css";

export function CopyText({ value, labels, multiline = false }: {
  value: string;
  labels: { copy: string; copied: string; failed: string };
  multiline?: boolean;
}) {
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(labels.copied);
    } catch {
      setStatus(labels.failed);
    }
  }

  return (
    <div className={styles.copyBlock}>
      <div className={styles.copyRow}>
        <code className={multiline ? styles.prompt : undefined}>{value}</code>
        <button type="button" onClick={copy}>{labels.copy}</button>
      </div>
      <span role="status">{status}</span>
    </div>
  );
}
