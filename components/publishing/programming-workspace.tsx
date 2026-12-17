"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { MAX_REEL_COLLABORATORS } from "@/lib/publishing/reel-collaborators";
import styles from "./publishing.module.css";
import { publishingRequest, usePublishingData } from "./use-publishing";
import type { ScheduledPublication } from "./types";
import MediaUploader from "./media-uploader";

export function monthDays(date: Date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return [...Array(first.getDay()).fill(null), ...Array.from({ length: count }, (_, index) => index + 1)];
}

export function publicationIsInMonth(value: string, month: Date) {
  const date = new Date(value);
  return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
}

function localDateTimeInput(value: string | null | undefined) {
  const date = value ? new Date(value) : new Date(Date.now() + 3_600_000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function ProgrammingWorkspace() {
  const { t, locale } = useI18n();
  const data = usePublishingData();
  const [accountId, setAccountId] = useState("");
  const [selectedMedia, setSelectedMedia] = useState<string[]>([]);
  const [mediaType, setMediaType] = useState<"POST" | "REEL" | "CAROUSEL">("REEL");
  const [caption, setCaption] = useState("");
  const [coverId, setCoverId] = useState("");
  const [collaborators, setCollaborators] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState("");
  const days = useMemo(() => monthDays(calendarMonth), [calendarMonth]);
  const effectiveAccount = accountId || data.accounts[0]?.id || "";
  const selectedAccount = data.accounts.find(account => account.id === effectiveAccount);
  const showCollaborators = mediaType === "REEL" && selectedAccount?.canInviteReelCollaborators === true;
  const coverOptions = data.media.filter(asset => asset.mediaType === "IMAGE");
  const mediaOptions = data.media.filter(asset =>
    mediaType === "CAROUSEL" || asset.mediaType === (mediaType === "REEL" ? "VIDEO" : "IMAGE")
  );
  const monthPublications = useMemo(() => data.publications.filter(item => item.scheduledFor && publicationIsInMonth(item.scheduledFor, calendarMonth)).sort((a, b) => Date.parse(a.scheduledFor!) - Date.parse(b.scheduledFor!)), [data.publications, calendarMonth]);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = new Date();
  const weekdays = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2026, 10, 15 + index)));
  const statusLabels = { DRAFT: t("Publication draft"), SCHEDULED: t("Publication scheduled"), QUEUED: t("Publication queued"), PROCESSING: t("Publication processing"), PUBLISHED: t("Publication published"), FAILED: t("Failed"), CANCELLED: t("Publication cancelled") };
  function calendarEvent(item: ScheduledPublication) {
    return <a className={styles.event} href={`#publication-${item.id}`} key={item.id} data-status={item.status}>
      <strong>{new Date(item.scheduledFor!).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} · {item.type === "REEL" ? "Reel" : t(item.type === "CAROUSEL" ? "Carousel" : "Post")}</strong>
      <span className={styles.mediaName}>{item.assets?.[0]?.asset.filename || item.caption || item.instagramAccount?.username}</span><span>{statusLabels[item.status]}</span>
    </a>;
  }

  async function createPublication(publishNow: boolean) {
    if (!effectiveAccount || selectedMedia.length === 0) return;
    setSubmitting(true); setFeedback(null);
    try {
      await publishingRequest<ScheduledPublication>("/api/publishing/publications", {
        method: "POST",
        body: JSON.stringify({
          instagramAccountId: effectiveAccount,
          assetIds: mediaType === "REEL" && coverId ? [...selectedMedia, coverId] : selectedMedia,
          type: mediaType === "POST" ? "IMAGE_POST" : mediaType,
          reelMode: "STANDARD",
          collaborators: showCollaborators ? collaborators.split(",").map(username => username.trim()).filter(Boolean) : undefined,
          caption, publishNow,
          scheduledFor: publishNow ? undefined : new Date(scheduledAt).toISOString(),
          timezone,
        }),
      });
      setFeedback(publishNow ? t("Publication queued successfully.") : t("Publication scheduled successfully."));
      setCaption(""); setSelectedMedia([]); setScheduledAt("");
      setCoverId(""); setCollaborators("");
      await data.refresh();
    } catch (cause) { setFeedback(cause instanceof Error ? cause.message : t("The request could not be completed.")); }
    finally { setSubmitting(false); }
  }

  async function updatePublication(id: string, action: "cancel" | "publish" | "reschedule", date?: string) {
    setFeedback(null);
    try {
      await publishingRequest(`/api/publishing/publications?id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ action, scheduledFor: date ? new Date(date).toISOString() : undefined, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
      await data.refresh();
      setEditingId(null); setEditingDate("");
    } catch (cause) { setFeedback(cause instanceof Error ? cause.message : t("The request could not be completed.")); }
  }

  return <div className={styles.page}>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>{t("Instagram publishing")}</p><h1 className={styles.title}>{t("Scheduling")}</h1><p className={styles.subtitle}>{t("Create, schedule and follow every post from one calendar.")}</p></div>
      <nav className={styles.tabs} aria-label={t("Publishing sections")}><Link className={`${styles.tab} ${styles.tabActive}`} href="/scheduling">{t("Scheduling")}</Link><Link className={styles.tab} href="/speed-post">{t("Speed Post")}</Link></nav>
    </header>
    {data.error && <p className={`${styles.notice} ${styles.error}`} role="alert">{t("Publishing data could not be loaded.")} {data.error}</p>}
    {feedback && <p className={styles.notice} role="status">{feedback}</p>}
    <div className={styles.grid}>
      <section className={styles.panel} aria-labelledby="new-publication"><h2 id="new-publication">{t("New publication")}</h2><div className={styles.fields}>
        <label className={styles.field}>{t("Instagram account")}<select className={styles.control} value={effectiveAccount} onChange={e => { setAccountId(e.target.value); setCollaborators(""); }}><option value="">{t("Select an account")}</option>{data.accounts.map(a => <option key={a.id} value={a.id}>@{a.username}</option>)}</select></label>
        <label className={styles.field}>{t("Format")}<select className={styles.control} value={mediaType} onChange={e => { setMediaType(e.target.value as typeof mediaType); setSelectedMedia([]); setCoverId(""); setCollaborators(""); }}><option value="POST">{t("Post")}</option><option value="REEL">Reel</option><option value="CAROUSEL">{t("Carousel")}</option></select></label>
        <label className={styles.field}>{t("Caption")}<textarea className={styles.control} maxLength={2200} value={caption} onChange={e => setCaption(e.target.value)} placeholder={t("Write the caption and hashtags...")} /></label>
        {mediaType === "REEL" && <label className={styles.field}>{t("Reel cover")} {t("(optional)")}
          <select className={styles.control} value={coverId} onChange={event => setCoverId(event.target.value)}>
            <option value="">{t("Use the default cover")}</option>
            {coverOptions.map(asset => <option value={asset.id} key={asset.id}>{asset.filename}</option>)}
          </select>
          {!coverOptions.length && <span className={styles.muted}>{t("Upload a JPEG to choose it as the Reel cover.")}</span>}
        </label>}
        {showCollaborators && <label className={styles.field}>{t("Reel collaborators")} {t("(optional)")}
          <input className={styles.control} value={collaborators} onChange={event => setCollaborators(event.target.value)} />
          <span className={styles.muted}>{t("Enter up to {count} usernames separated by commas.", { count: MAX_REEL_COLLABORATORS })}</span>
        </label>}
        <label className={styles.field}>{t("Date and time")}<input className={styles.control} type="datetime-local" value={scheduledAt} min={localDateTimeInput(new Date().toISOString())} onChange={e => setScheduledAt(e.target.value)} /></label>
        <div className={styles.row}><button className={`${styles.button} ${styles.primary}`} disabled={submitting || !scheduledAt || !effectiveAccount || selectedMedia.length === 0} onClick={() => void createPublication(false)}>{t("Schedule")}</button><button className={styles.button} disabled={submitting || !effectiveAccount || selectedMedia.length === 0} onClick={() => void createPublication(true)}>{t("Publish now")}</button></div>
      </div></section>
      <div className={styles.fields}>
        <section className={styles.panel}><h2>{t("Private media library")} · <span className={styles.counter}>{selectedMedia.length}</span></h2><MediaUploader onUploaded={data.refresh} />{data.loading ? <p className={styles.muted}>{t("Loading...")}</p> : mediaOptions.length === 0 ? <p className={styles.notice}>{t("No media uploaded yet. Use the secure uploader to add photos or videos.")}</p> : <div className={styles.mediaGrid}>{mediaOptions.map(asset => { const selected = selectedMedia.includes(asset.id); return <button type="button" key={asset.id} aria-pressed={selected} className={`${styles.media} ${selected ? styles.mediaSelected : ""}`} onClick={() => setSelectedMedia(items => selected ? items.filter(id => id !== asset.id) : mediaType === "CAROUSEL" ? [...items, asset.id].slice(0,10) : [asset.id])}><span className={styles.thumb}>{asset.mediaType === "VIDEO" ? "▶" : "▧"}</span><span className={styles.mediaName}>{asset.filename}</span></button>; })}</div>}</section>
      </div>
    </div>
        <section className={styles.panel} aria-labelledby="calendar-title">
          <div className={styles.calendarHeader}><div><p className={styles.eyebrow}>{t("Publishing calendar")}</p><h2 id="calendar-title">{new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(calendarMonth)}</h2></div>
            <div className={styles.row}><button type="button" className={styles.button} onClick={() => setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>{t("Today")}</button><button type="button" className={styles.button} aria-label={t("Previous month")} onClick={() => setCalendarMonth(value => new Date(value.getFullYear(), value.getMonth() - 1, 1))}>←</button><button type="button" className={styles.button} aria-label={t("Next month")} onClick={() => setCalendarMonth(value => new Date(value.getFullYear(), value.getMonth() + 1, 1))}>→</button></div>
          </div>
          <p className={styles.muted}>{t("Times shown in {timezone}.", { timezone })}</p>
          {data.loading ? <p role="status" className={styles.notice}>{t("Loading...")}</p> : data.error ? <p className={styles.notice}>{t("Publishing data could not be loaded.")}</p> : <>
            <div className={styles.calendarWrap} role="region" aria-labelledby="calendar-title" tabIndex={0}><div className={styles.calendar}>
              {weekdays.map((weekday, index) => <span className={styles.dayNumber} key={`weekday-${index}`}>{weekday}</span>)}
              {days.map((day, index) => <div className={`${styles.day} ${day === today.getDate() && publicationIsInMonth(today.toISOString(), calendarMonth) ? styles.today : ""}`} key={index}>
                {day && <><time className={styles.dayNumber} dateTime={`${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`}>{day}</time>{monthPublications.filter(item => new Date(item.scheduledFor!).getDate() === day).map(calendarEvent)}</>}
              </div>)}
            </div></div>
            <ol className={styles.agenda}>{monthPublications.map(item => <li key={item.id}><p className={styles.dayNumber}>{new Date(item.scheduledFor!).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}</p>{calendarEvent(item)}</li>)}</ol>
            {!monthPublications.length && <p className={styles.notice}>{t("No publications scheduled for this month.")}</p>}
          </>}
        </section>
    <section className={styles.panel}><h2>{t("History and status")}</h2><div className={styles.list}>{data.publications.length === 0 ? <p className={styles.muted}>{t("No publications yet.")}</p> : data.publications.map(item => <article className={styles.listItem} id={`publication-${item.id}`} tabIndex={-1} key={item.id}><div><strong>{item.type === "REEL" ? "Reel" : t(item.type === "CAROUSEL" ? "Carousel" : "Post")}</strong> <span className={styles.status}>{statusLabels[item.status]}</span><p className={styles.muted}>{item.scheduledFor ? new Date(item.scheduledFor).toLocaleString(locale) : t("Publish immediately")}{item.lastError ? ` · ${item.lastError}` : ""}</p>{editingId === item.id && <div className={styles.row}><input aria-label={t("Date and time")} className={styles.control} type="datetime-local" value={editingDate} min={localDateTimeInput(new Date().toISOString())} onChange={event => setEditingDate(event.target.value)} /><button className={`${styles.button} ${styles.primary}`} disabled={!editingDate} onClick={() => void updatePublication(item.id,"reschedule",editingDate)}>{t("Save changes")}</button><button className={styles.button} onClick={() => { setEditingId(null); setEditingDate(""); }}>{t("Cancel")}</button></div>}</div><div className={styles.row}>{item.status === "DRAFT" && <button className={styles.button} onClick={() => void updatePublication(item.id,"publish")}>{t("Publish now")}</button>}{["DRAFT","SCHEDULED","FAILED"].includes(item.status) && <button className={styles.button} onClick={() => { setEditingId(item.id); setEditingDate(localDateTimeInput(item.scheduledFor)); }}>{t("Edit")}</button>}{["DRAFT","SCHEDULED","FAILED"].includes(item.status) && <button className={`${styles.button} ${styles.danger}`} onClick={() => void updatePublication(item.id,"cancel")}>{t("Cancel")}</button>}</div></article>)}</div></section>
  </div>;
}
