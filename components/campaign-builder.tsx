"use client";

/**
 * Campaign Builder
 *
 * Two-pane campaign editor: a control panel on the left and a live phone
 * preview on the right. Used for both creating and editing a campaign.
 *
 * Turn 1 wires the fully-functional pieces: trigger scope (specific / any /
 * next post), match mode (specific words / any word), the opening + reveal DM
 * text, public reply, and the tracked link. Button-driven delivery and the
 * follow / email / follow-up steps arrive in later turns.
 */

import { useNewDesign } from "./dashboard-shell";
import CampaignWizard from "./campaign-wizard";
import { campaignTriggerFields, validateCampaignDraft, type TriggerScope } from "./campaign-validation";
import { storyIdFromPermalink } from "@/lib/automation/story-reply-scoping";
import { Button, EmptyState, Skeleton } from "./ui/primitives";
import { Input, Select, Textarea, Toggle as UiToggle } from "./ui/fields";
import wizardStyles from "./campaigns.module.css";
import { useI18n } from "@/lib/i18n/provider";
import type { CampaignTemplateDraft } from "@/lib/templates/campaign-templates";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AccountSelect, { type AccountOption } from "@/components/account-select";
import PostPicker from "@/components/post-picker";
import CampaignPreview, { type PreviewTab } from "@/components/campaign-preview";
import { readCache, writeCache } from "@/lib/client-cache";
import {
  IMPORT_QUEUE_KEY,
  IMPORT_ACCOUNT_KEY,
  type ImportRow,
} from "@/lib/import-queue";

type MatchMode = "specific" | "any";

interface LoadedCampaign {
  id: string;
  name: string;
  postId: string | null;
  postUrl: string | null;
  pendingNextReel: boolean;
  matchAnyPost: boolean;
  keywords: string[];
  matchAnyWord: boolean;
  dmTriggerEnabled: boolean;
  directMessageSince?: string | null;
  dmMessage: string;
  openingDmEnabled: boolean;
  openingDmMessage: string | null;
  openingDmButtonLabel: string | null;
  linkButtonLabel: string | null;
  requireFollow: boolean;
  followPromptMessage: string | null;
  followPromptButtonLabel: string | null;
  followUpEnabled: boolean;
  followUpMessage: string | null;
  followUpDelayMinutes: number | null;
  publicReplyEnabled: boolean;
  publicReplyMessage: string | null;
  publicReplyMessages: string[];
  isActive: boolean;
  instagramAccountId: string;
  trackedLinks?: { destinationUrl: string; label?: string | null }[];
}

interface CampaignBuilderProps {
  mode: "new" | "edit";
  campaignId?: string;
  templateDraft?: CampaignTemplateDraft;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </div>
  );
}

function Radio({
  checked,
  onSelect,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
        checked ? "border-accent bg-accent/5" : "border-border hover:border-border-hover"
      }`}
    >
      <span
        className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
          checked ? "border-accent" : "border-zinc-500"
        }`}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-accent" />}
      </span>
      <span className="flex-1 text-foreground">{children}</span>
    </button>
  );
}

function Toggle({
  on,
  onToggle,
  disabled,
}: {
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
        on ? "bg-accent" : "bg-zinc-300"
      }`}
    >
      <span
        className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${
          on ? "left-6" : "left-1"
        }`}
      />
    </button>
  );
}

export default function CampaignBuilder({ mode, campaignId, templateDraft }: CampaignBuilderProps) {
  const { t } = useI18n();
  const router = useRouter();
  const newDesign = useNewDesign();
  const templateExample = templateDraft?.example;
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const [editError, setEditError] = useState(false);

  const [loading, setLoading] = useState(mode === "edit");
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState(templateDraft?.name ?? "");
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(!templateDraft);

  const [triggerScope, setTriggerScope] = useState<TriggerScope>(templateDraft?.triggerScope ?? "specific");
  const [postId, setPostId] = useState<string | null>(null);
  const [postUrl, setPostUrl] = useState<string | null>(null);
  const [postThumb, setPostThumb] = useState<string | null>(null);
  const [postCaption, setPostCaption] = useState("");

  // Post IDs already tied to another automation on this account, so the picker
  // can flag them and the user knows not to double-assign. Maps postId ->
  // the campaign name using it (for the tooltip).
  const [usedPosts, setUsedPosts] = useState<Record<string, string>>({});

  const [matchMode, setMatchMode] = useState<MatchMode>("specific");
  const [keywordText, setKeywordText] = useState(templateDraft?.keywordText ?? "");
  const [dmTriggerEnabled, setDmTriggerEnabled] = useState(false);

  const [publicReplyEnabled, setPublicReplyEnabled] = useState(false);
  const [publicReplyMessages, setPublicReplyMessages] = useState<string[]>([""]);

  const [openingDmEnabled, setOpeningDmEnabled] = useState(Boolean(templateExample?.opening));
  const [openingDmMessage, setOpeningDmMessage] = useState(templateExample?.opening?.message ?? "");
  const [openingDmButtonLabel, setOpeningDmButtonLabel] = useState(templateExample?.opening?.button ?? "");

  const [dmMessage, setDmMessage] = useState(templateDraft?.dmMessage ?? "");
  const [linkOpen, setLinkOpen] = useState(Boolean(templateExample));
  const [trackedDestinationUrl, setTrackedDestinationUrl] = useState("");
  const [linkButtonLabel, setLinkButtonLabel] = useState(templateExample?.linkButton ?? (newDesign ? t("Open link") : "Open link"));
  const [secondLinkOpen, setSecondLinkOpen] = useState(false);
  const [secondaryDestinationUrl, setSecondaryDestinationUrl] = useState("");
  const [secondaryButtonLabel, setSecondaryButtonLabel] = useState(newDesign ? t("Open link") : "Open link");
  const [requireFollow, setRequireFollow] = useState(Boolean(templateExample?.follow));
  const [followPromptMessage, setFollowPromptMessage] = useState(templateExample?.follow?.message ?? "");
  const [followPromptButtonLabel, setFollowPromptButtonLabel] =
    useState(templateExample?.follow?.button ?? (newDesign ? t("i'm following") : "i'm following"));
  const [followUpEnabled, setFollowUpEnabled] = useState(false);
  const [followUpMessage, setFollowUpMessage] = useState("");
  const [followUpDelayMinutes, setFollowUpDelayMinutes] = useState(0);

  const [previewTab, setPreviewTab] = useState<PreviewTab>("dm");

  // CSV import queue. When present, each save advances to the next row instead
  // of returning to the campaigns list.
  const [importQueue, setImportQueue] = useState<ImportRow[] | null>(null);
  const [importTotal, setImportTotal] = useState(0);

  const keywords = useMemo(
    () =>
      keywordText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    [keywordText]
  );

  // Fetch the connected account's real avatar for the preview (cache-first so
  // it shows instantly on a return visit instead of a blank circle).
  useEffect(() => {
    if (!selectedAccountId) return;
    let cancelled = false;
    const cacheKey = `ig-avatar:${selectedAccountId}`;
    const cached = readCache<string | null>(cacheKey, 30 * 60 * 1000);
    // Hydrating state from cache is a legitimate effect use here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cached.data !== null) setAvatarUrl(cached.data);

    const params = new URLSearchParams({ instagramAccountId: selectedAccountId });
    fetch(`/api/instagram/profile?${params}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const url = d.success ? d.data.profilePictureUrl ?? null : null;
        setAvatarUrl(url);
        writeCache(cacheKey, url);
      })
      .catch(() => {
        if (!cancelled && cached.data === null) setAvatarUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAccountId]);

  // Load accounts (both modes need them for the preview username + selector).
  useEffect(() => {
    fetch("/api/dashboard/stats")
      .then(async (r) => { if (newDesign && !r.ok) throw Error(); return r.json(); })
      .then((payload) => {
        if (!payload.success) { if (newDesign) setAccountsError(true); return; }
        const next: AccountOption[] = payload.data.instagramAccounts ?? [];
        setAccounts(next);
        setSelectedAccountId(
          (prev) => {
            const preferred = newDesign && mode === "new" ? new URLSearchParams(window.location.search).get("instagramAccountId") : null;
            return (newDesign ? (next.some((a) => a.id === prev) ? prev : "") : prev) || (next.some((a) => a.id === preferred) ? preferred! : null) || payload.data.selectedInstagramAccountId || next[0]?.id || "";
          }
        );
      })
      .catch(() => { setAccounts([]); if (newDesign) setAccountsError(true); })
      .finally(() => setAccountsLoading(false));
  }, [newDesign, mode, loadVersion]);

  // Prefill when editing.
  useEffect(() => {
    if (mode !== "edit" || !campaignId) return;
    fetch("/api/automations", { cache: "no-store" })
      .then((r) => r.json())
      .then((payload) => {
        if (!payload.success) { if (newDesign) setEditError(true); else setNotFound(true); return; }
        const c = (payload.data as LoadedCampaign[]).find((x) => x.id === campaignId);
        if (!c) return setNotFound(true);
        setName(c.name);
        setSelectedAccountId(c.instagramAccountId);
        setTriggerScope(
          c.directMessageSince ? "dm" : storyIdFromPermalink(c.postUrl) ? "story" : c.matchAnyPost ? "any" : c.pendingNextReel ? "next" : "specific"
        );
        setPostId(c.postId);
        setPostUrl(c.postUrl);
        setMatchMode(c.matchAnyWord ? "any" : "specific");
        setKeywordText(c.keywords.join(", "));
        setDmTriggerEnabled(!c.directMessageSince && c.dmTriggerEnabled);
        setPublicReplyEnabled(!storyIdFromPermalink(c.postUrl) && c.publicReplyEnabled);
        setPublicReplyMessages(
          c.publicReplyMessages?.length
            ? c.publicReplyMessages
            : c.publicReplyMessage
              ? [c.publicReplyMessage]
              : [""]
        );
        setOpeningDmEnabled(!storyIdFromPermalink(c.postUrl) && c.openingDmEnabled);
        setOpeningDmMessage(c.openingDmMessage ?? "");
        setOpeningDmButtonLabel(c.openingDmButtonLabel ?? "");
        setDmMessage(c.dmMessage);
        setLinkButtonLabel(c.linkButtonLabel ?? "Open link");
        setIsActive(c.isActive);
        const link = c.trackedLinks?.[0]?.destinationUrl ?? "";
        setTrackedDestinationUrl(link);
        setLinkOpen(Boolean(link));
        const secondLink = c.trackedLinks?.[1];
        setSecondaryDestinationUrl(secondLink?.destinationUrl ?? "");
        setSecondaryButtonLabel(secondLink?.label ?? "Open link");
        setSecondLinkOpen(Boolean(secondLink?.destinationUrl));
        setRequireFollow(c.requireFollow ?? false);
        setFollowPromptMessage(c.followPromptMessage ?? "");
        setFollowPromptButtonLabel(
          c.followPromptButtonLabel ?? "i'm following"
        );
        setFollowUpEnabled(c.followUpEnabled ?? false);
        setFollowUpMessage(c.followUpMessage ?? "");
        setFollowUpDelayMinutes(c.followUpDelayMinutes ?? 0);
      })
      .catch(() => { if (newDesign) setEditError(true); else setNotFound(true); })
      .finally(() => setLoading(false));
  }, [mode, campaignId, newDesign, loadVersion]);

  // Track which posts on the selected account are already assigned to an
  // automation, so the picker can highlight them. The campaign being edited is
  // excluded — its own post should read as selected, not "taken".
  useEffect(() => {
    if (!selectedAccountId) return;
    let cancelled = false;
    fetch("/api/automations", { cache: "no-store" })
      .then((r) => r.json())
      .then((payload) => {
        if (cancelled || !payload.success) return;
        const map: Record<string, string> = {};
        for (const a of payload.data as LoadedCampaign[]) {
          if (!a.postId) continue;
          if (a.instagramAccountId !== selectedAccountId) continue;
          if (mode === "edit" && a.id === campaignId) continue;
          map[a.postId] = a.name;
        }
        setUsedPosts(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedAccountId, mode, campaignId]);

  // Prefill the editable fields from one queued import row. The reel is left
  // unset so the user picks it per row.
  function prefillFromRow(row: ImportRow) {
    setName(row.name ?? "");
    setTriggerScope("specific");
    setPostId(null);
    setPostUrl(null);
    setPostThumb(null);
    setPostCaption("");
    setMatchMode("specific");
    setKeywordText((row.keywords ?? []).join(", "));
    setDmMessage(row.dmMessage ?? "");
    setPublicReplyEnabled(Boolean(row.publicReply));
    setPublicReplyMessages(row.publicReply ? [row.publicReply] : [""]);
    const hasOpening = Boolean(row.openingDmMessage);
    setOpeningDmEnabled(hasOpening);
    setOpeningDmMessage(row.openingDmMessage ?? "");
    setOpeningDmButtonLabel(
      row.openingDmButtonLabel || (hasOpening ? "Send link" : "")
    );
    const link = row.trackedUrl ?? "";
    setTrackedDestinationUrl(link);
    setLinkOpen(Boolean(link));
    setError(null);
  }

  // Pick up a staged CSV import (new mode only) and prefill the first row.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (mode !== "new") return;
    try {
      const raw = window.localStorage.getItem(IMPORT_QUEUE_KEY);
      const acct = window.localStorage.getItem(IMPORT_ACCOUNT_KEY);
      if (!raw) return;
      const queue = JSON.parse(raw) as ImportRow[];
      if (!Array.isArray(queue) || queue.length === 0) return;
      setImportQueue(queue);
      setImportTotal(queue.length);
      if (acct) setSelectedAccountId(acct);
      prefillFromRow(queue[0]);
    } catch {
      // ignore a malformed queue
    }
  }, [mode]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const username =
    accounts.find((a) => a.id === selectedAccountId)?.username ?? "yourbrand";

  function handlePostSelect(
    id: string,
    url?: string,
    thumb?: string,
    caption?: string
  ) {
    if (newDesign) setError(null);
    setPostId(id);
    setPostUrl(url ?? null);
    setPostThumb(thumb ?? null);
    setPostCaption(caption ?? "");
  }

  function ensureLinkToken() {
    setDmMessage((cur) => (cur.includes("{link}") ? cur : `${cur.trim()} {link}`.trim()));
  }

  const isStory = triggerScope === "story";
  const isDirect = triggerScope === "dm";
  const triggerFields = campaignTriggerFields({ triggerScope, postId, postUrl, dmTriggerEnabled });
  const draft = { selectedAccountId, triggerScope, postId, postUrl, matchMode, keywords, name, dmMessage, openingDmEnabled, openingDmMessage, openingDmButtonLabel, publicReplyEnabled, publicReplyMessages, trackedDestinationUrl, secondaryDestinationUrl, linkButtonLabel, secondaryButtonLabel, requireFollow, followPromptMessage, followPromptButtonLabel, followUpEnabled, followUpMessage, followUpDelayMinutes };

  function changeTriggerScope(scope: TriggerScope) {
    if (isStory || scope === "story" || scope === "dm") { setPostId(null); setPostUrl(null); setPostThumb(null); setPostCaption(""); }
    if (scope === "story") { setPublicReplyEnabled(false); setOpeningDmEnabled(false); setIsActive(false); setPreviewTab("dm"); }
    if (scope === "dm") { setPublicReplyEnabled(false); setMatchMode("specific"); setIsActive(false); setPreviewTab("dm"); }
    setTriggerScope(scope);
    setError(null);
  }

  const storySettings = <><Input label={t("Story link")} type="url" value={postUrl ?? ""} onChange={(event) => { setPostUrl(event.target.value); setPostId(storyIdFromPermalink(event.target.value.trim())); setError(null); }} placeholder="https://www.instagram.com/stories/username/123456789/" hint={t("Only matching text replies to this Story can receive the DM. Mentions and reactions are not supported here.")} /><p className={wizardStyles.muted}>{t("Story campaigns start paused by default. You can explicitly activate them after confirming the original Story link and received Story ID in a real test.")}</p></>;

  async function handleSubmit(activeValue: boolean) {
    if (newDesign || isStory || isDirect || templateDraft) {
      if (saving) return;
      const issue = validateCampaignDraft(draft);
      if (issue) { setError(t(issue)); return; }
    }
    if (templateExample && !trackedDestinationUrl.trim()) {
      setError(t("Add the destination URL before saving this template."));
      return;
    }
    setError(null);

    if (!selectedAccountId) return setError(t("Connect an Instagram account first."));
    if (triggerScope === "specific" && !postId)
      return setError(t("Pick a post or reel to trigger the campaign."));
    if (matchMode === "specific" && keywords.length === 0)
      return setError(t("Add at least one keyword, or switch to any word."));
    if (!dmMessage.trim()) return setError(t("Add the DM with the link."));
    if (openingDmEnabled && (!openingDmMessage.trim() || !openingDmButtonLabel.trim()))
      return setError(t("Your opening DM needs a message and a button label."));

    setSaving(true);

    const payload = {
      name: name.trim() || (newDesign ? t("Campaign for @{username}", { username }) : `Campaign for @${username}`),
      instagramAccountId: selectedAccountId,
      ...triggerFields,
      directMessagesOnly: isDirect,
      matchAnyWord: matchMode === "any",
      keywords: matchMode === "any" ? [] : keywords,
      dmMessage,
      openingDmEnabled: !isStory && openingDmEnabled,
      openingDmMessage: !isStory && openingDmEnabled ? openingDmMessage : null,
      openingDmButtonLabel: !isStory && openingDmEnabled ? openingDmButtonLabel : null,
      publicReplyEnabled: !isStory && !isDirect && publicReplyEnabled,
      publicReplyMessages: !isStory && !isDirect && publicReplyEnabled
        ? publicReplyMessages.map((m) => m.trim()).filter(Boolean)
        : [],
      trackedDestinationUrl: trackedDestinationUrl.trim() || "",
      linkButtonLabel: linkButtonLabel.trim() || (newDesign ? t("Open link") : "Open link"),
      secondaryDestinationUrl: secondaryDestinationUrl.trim() || "",
      secondaryButtonLabel: secondaryButtonLabel.trim() || (newDesign ? t("Open link") : "Open link"),
      requireFollow,
      followPromptMessage: requireFollow ? followPromptMessage.trim() : "",
      followPromptButtonLabel: requireFollow
        ? followPromptButtonLabel.trim() || (newDesign ? t("i'm following") : "i'm following")
        : "",
      followUpEnabled,
      followUpMessage: followUpEnabled ? followUpMessage.trim() : "",
      followUpDelayMinutes: followUpEnabled ? followUpDelayMinutes : 0,
      isActive: activeValue,
    };

    try {
      const res =
        mode === "new"
          ? await fetch("/api/automations", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch(`/api/automations?id=${campaignId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
      const data = await res.json();
      if (data.success && (!newDesign || res.ok)) {
        // The post we just assigned is now in use. Reflect it immediately so
        // the picker flags it on the next imported row — the fetch that builds
        // this map doesn't re-run while the builder stays mounted through the
        // import queue.
        if (triggerScope === "specific" && postId) {
          const assignedPostId = postId;
          setUsedPosts((prev) => ({ ...prev, [assignedPostId]: payload.name }));
        }
        // Importing: advance to the next queued row instead of leaving.
        if (importQueue && importQueue.length > 1) {
          const remaining = importQueue.slice(1);
          try {
            window.localStorage.setItem(
              IMPORT_QUEUE_KEY,
              JSON.stringify(remaining)
            );
          } catch {
            // ignore
          }
          setImportQueue(remaining);
          prefillFromRow(remaining[0]);
          setSaving(false);
          if (typeof window !== "undefined") window.scrollTo({ top: 0 });
          return;
        }
        if (importQueue) {
          try {
            window.localStorage.removeItem(IMPORT_QUEUE_KEY);
            window.localStorage.removeItem(IMPORT_ACCOUNT_KEY);
          } catch {
            // ignore
          }
        }
        // refresh() busts the router cache so the list reflects the save
        // instead of landing on a stale (empty) campaigns page.
        router.push(newDesign ? `/campaigns?${new URLSearchParams({ instagramAccountId: selectedAccountId })}` : "/campaigns");
        router.refresh();
      } else {
        if (newDesign) { setError(t("Could not save the campaign. Check the settings and try again.")); return; }
        // Surface the specific field that failed validation instead of a
        // generic "Invalid input".
        const fieldErrors = data.details?.fieldErrors as
          | Record<string, string[]>
          | undefined;
        const firstField = fieldErrors && Object.keys(fieldErrors)[0];
        setError(
          firstField
            ? `${firstField}: ${fieldErrors[firstField][0]}`
            : data.error ?? t("Failed to save campaign")
        );
        if (typeof window !== "undefined")
          window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch {
      setError(t("Failed to save campaign"));
    } finally {
      setSaving(false);
    }
  }

  // Skip the current imported row without saving a campaign for it, advancing
  // to the next one (or finishing the import if it was the last).
  function skipRow() {
    if (!importQueue) return;
    setError(null);
    if (importQueue.length > 1) {
      const remaining = importQueue.slice(1);
      try {
        window.localStorage.setItem(IMPORT_QUEUE_KEY, JSON.stringify(remaining));
      } catch {
        // ignore
      }
      setImportQueue(remaining);
      prefillFromRow(remaining[0]);
      if (typeof window !== "undefined") window.scrollTo({ top: 0 });
      return;
    }
    // Last row skipped — finish the import.
    try {
      window.localStorage.removeItem(IMPORT_QUEUE_KEY);
      window.localStorage.removeItem(IMPORT_ACCOUNT_KEY);
    } catch {
      // ignore
    }
    router.push("/campaigns");
    router.refresh();
  }

  if (newDesign && (loading || accountsLoading)) return <Skeleton label={t("Loading campaign settings")} />;
  if (newDesign && (accountsError || editError)) return <EmptyState title={t("Campaign settings unavailable")} action={<Button onClick={() => { setAccountsLoading(true); setAccountsError(false); setEditError(false); setLoadVersion((n) => n + 1); if (mode === "edit") setLoading(true); }}>{t("Try again")}</Button>} />;
  if (newDesign && !accounts.length) return <EmptyState title={t("Connect Instagram")} action={<a className={wizardStyles.primaryLink} href="/api/instagram/connect">{t("Connect Instagram")}</a>} />;

  if (loading) {
    return <div className="panel h-64 rounded" />;
  }

  if (newDesign && notFound) return <EmptyState title={t("Campaign not found.")} action={<Button onClick={() => router.push("/campaigns")}>{t("Back to campaigns")}</Button>} />;
  if (notFound) {
    return (
      <div className="panel rounded p-8 text-center">
        <p className="text-sm text-muted">{t("Campaign not found.")}</p>
        <button
          onClick={() => router.push("/campaigns")}
          className="mt-4 rounded border border-border px-4 py-2 text-sm text-muted hover:text-foreground"
        >
          {t("Back to campaigns")}
        </button>
      </div>
    );
  }

  if (newDesign || isDirect || templateDraft) {
    const configuration = <>
      {importQueue && <div><p>{t("Imported campaigns are confirmed one at a time.")}</p><Button variant="secondary" onClick={skipRow}>{t("Skip")}</Button></div>}
      <Input label={t("Campaign name")} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} hint={t("(optional)")} />
      <Select label={t("Instagram account")} value={selectedAccountId} disabled={mode === "edit"} onChange={(e) => { setSelectedAccountId(e.target.value); setPostId(null); setPostUrl(null); setPostThumb(null); setPostCaption(""); setAvatarUrl(null); }}>
        {accounts.map((a) => <option key={a.id} value={a.id}>@{a.username}</option>)}
      </Select>
      {mode === "edit" && <p className={wizardStyles.muted}>{t("This campaign's account is fixed. Create a new campaign to use another account.")}</p>}
      <fieldset><legend>{t("Campaign trigger")}</legend>{(["specific", "any", "next", "story", "dm"] as const).map((scope) => <label className={wizardStyles.radio} key={scope}><input type="radio" name="trigger-scope" checked={triggerScope === scope} onChange={() => changeTriggerScope(scope)} />{t(scope === "specific" ? "a specific post or reel" : scope === "any" ? "any post or reel" : scope === "next" ? "next post or reel" : scope === "dm" ? "Only incoming DMs" : "Text reply to a specific Story")}</label>)}</fieldset>
      {triggerScope === "specific" && <div className={wizardStyles.picker}><PostPicker key={selectedAccountId} selectedPostId={postId} instagramAccountId={selectedAccountId} usedPostIds={usedPosts} onSelect={handlePostSelect} /></div>}
      {isStory && storySettings}
      {!isDirect && <fieldset><legend>{t(isStory ? "And this reply has" : "And this comment has")}</legend>{(["specific", "any"] as const).map((match) => <label className={wizardStyles.radio} key={match}><input type="radio" name="keyword-mode" checked={matchMode === match} onChange={() => setMatchMode(match)} />{t(match === "specific" ? "a specific word or words" : "any word")}</label>)}</fieldset>}
      {matchMode === "specific" && <Input label={t("Keywords")} value={keywordText} onChange={(e) => setKeywordText(e.target.value)} hint={t("Use commas to separate words")} />}
      {!isStory && !isDirect && <UiToggle label={t("also reply when someone DMs")} checked={dmTriggerEnabled} onChange={(e) => setDmTriggerEnabled(e.target.checked)} />}
      {!isStory && (isDirect || dmTriggerEnabled) && <p className={wizardStyles.muted}>{t(!isDirect && matchMode === "any" ? "Every DM to this account gets the reply below — use with care." : "A DM containing any of these words gets the same reply, no comment needed.")}</p>}
    </>;
    const messages = <>
      {templateExample && <p className={wizardStyles.muted}>{t("Add the destination URL before saving this template.")}</p>}
      {!isDirect && <UiToggle label={t("reply to their comments under the post")} disabled={isStory} checked={publicReplyEnabled} onChange={(e) => setPublicReplyEnabled(e.target.checked)} />}
      {publicReplyEnabled && <>{publicReplyMessages.map((message, index) => <div className={wizardStyles.stack} key={index}><Textarea label={t("Public reply {number}", { number: index + 1 })} maxLength={1000} value={message} onChange={(e) => setPublicReplyMessages((list) => list.map((m, i) => i === index ? e.target.value : m))} />{publicReplyMessages.length > 1 && <Button variant="secondary" onClick={() => setPublicReplyMessages((list) => list.filter((_, i) => i !== index))}>{t("Remove reply")}</Button>}</div>)}{publicReplyMessages.length < 10 && <Button variant="secondary" onClick={() => setPublicReplyMessages((list) => [...list, ""])}>{t("+ Add another reply")}</Button>}</>}
      {publicReplyEnabled && <p className={wizardStyles.muted}>{t("One is picked at random each time, so replies don't look identical.")}</p>}
      <UiToggle label={t("an opening DM")} disabled={isStory} checked={openingDmEnabled} onChange={(e) => setOpeningDmEnabled(e.target.checked)} />
      {openingDmEnabled && <><Textarea label={t("Opening DM message")} maxLength={1000} value={openingDmMessage} onChange={(e) => setOpeningDmMessage(e.target.value)} /><Input label={t("Opening button label")} maxLength={64} value={openingDmButtonLabel} onChange={(e) => setOpeningDmButtonLabel(e.target.value)} /></>}
      <Textarea label={t("Main DM message")} maxLength={1000} value={dmMessage} onChange={(e) => setDmMessage(e.target.value)} hint={t("Use {username} to personalize and {link} for the tracked link.", { username: "{username}", link: "{link}" })} />
      <UiToggle label={t("Include a tracked link")} checked={linkOpen} onChange={(e) => { setLinkOpen(e.target.checked); if (!e.target.checked) { setTrackedDestinationUrl(""); setSecondaryDestinationUrl(""); setSecondLinkOpen(false); } }} />
      {linkOpen && <><Input label={t("Link URL")} type="url" value={trackedDestinationUrl} onChange={(e) => setTrackedDestinationUrl(e.target.value)} onBlur={ensureLinkToken} /><Input label={t("Link button label")} maxLength={20} value={linkButtonLabel} onChange={(e) => setLinkButtonLabel(e.target.value)} /><UiToggle label={t("Include a second link")} checked={secondLinkOpen} onChange={(e) => { setSecondLinkOpen(e.target.checked); if (!e.target.checked) setSecondaryDestinationUrl(""); }} />{secondLinkOpen && <><Input label={t("Second link URL")} type="url" value={secondaryDestinationUrl} onChange={(e) => setSecondaryDestinationUrl(e.target.value)} /><Input label={t("Second button label")} maxLength={20} value={secondaryButtonLabel} onChange={(e) => setSecondaryButtonLabel(e.target.value)} /></>}</>}
      <UiToggle label={t("a follow requirement first")} checked={requireFollow} onChange={(e) => setRequireFollow(e.target.checked)} />
      {requireFollow && <><Textarea label={t("Follow prompt message")} maxLength={1000} value={followPromptMessage} onChange={(e) => setFollowPromptMessage(e.target.value)} /><Input label={t("Follow button label")} maxLength={20} value={followPromptButtonLabel} onChange={(e) => setFollowPromptButtonLabel(e.target.value)} /><p className={wizardStyles.muted}>{t("We send the link only when Instagram confirms the follow. If verification is unavailable, the link stays protected and they can try again with the button.")}</p></>}
      <UiToggle label={t("a follow-up thank-you message")} checked={followUpEnabled} onChange={(e) => setFollowUpEnabled(e.target.checked)} />
      {followUpEnabled && <><Textarea label={t("Follow-up message")} maxLength={1000} value={followUpMessage} onChange={(e) => setFollowUpMessage(e.target.value)} /><Input label={t("Follow-up delay in minutes")} type="number" min={0} max={1440} step={1} value={followUpDelayMinutes} onChange={(e) => setFollowUpDelayMinutes(Number(e.target.value))} /></>}
    </>;
    const review = <><h2>{t("Review campaign settings")}</h2><dl className={wizardStyles.summary}>
      {[[t("Campaign name"), name.trim() || t("Campaign for @{username}", { username })], [t("Instagram account"), `@${username}`], [t("Campaign trigger"), isDirect ? t("Only incoming DMs") : isStory ? `${t("Text reply to a specific Story")} ${postUrl ?? ""}` : triggerScope === "specific" ? `${postId ?? ""} ${postUrl ?? ""}` : t(triggerScope === "any" ? "any post or reel" : "next post or reel")], [t("Keywords"), matchMode === "any" ? t("any word") : keywords.join(", ")], ...(!isDirect ? [[t(isStory ? "Text reply to a specific Story" : "also reply when someone DMs"), t(triggerFields.dmTriggerEnabled ? "Enabled" : "Disabled")]] : []), [t("Public reply"), publicReplyEnabled ? publicReplyMessages.map((m) => m.trim()).filter(Boolean).join("\n\n") : t("Disabled")], [t("Opening DM message"), openingDmEnabled ? openingDmMessage : t("Disabled")], [t("Opening button label"), openingDmEnabled ? openingDmButtonLabel : t("Disabled")], [t("Main DM message"), dmMessage], [t("Link URL"), trackedDestinationUrl || t("Disabled")], [t("Link button label"), trackedDestinationUrl ? linkButtonLabel.trim() || t("Open link") : t("Disabled")], [t("Second link URL"), secondaryDestinationUrl || t("Disabled")], [t("Second button label"), secondaryDestinationUrl ? secondaryButtonLabel.trim() || t("Open link") : t("Disabled")], [t("Follow prompt message"), requireFollow ? followPromptMessage || t("No text configured") : t("Disabled")], [t("Follow button label"), requireFollow ? followPromptButtonLabel.trim() || t("i'm following") : t("Disabled")], [t("Follow-up message"), followUpEnabled ? followUpMessage || t("No text configured") : t("Disabled")], [t("Follow-up delay in minutes"), followUpEnabled ? String(followUpDelayMinutes) : t("Disabled")]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || t("No text configured")}</dd></div>)}
    </dl><UiToggle label={t("Activate after confirmation")} checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /><p className={wizardStyles.muted}>{t("Activation allows future matching events to run. Confirmation does not send a test DM.")}</p></>;
    return <CampaignWizard key={importQueue ? importQueue.length : "draft"} configuration={configuration} messages={messages} review={review} preview={<CampaignPreview tab={previewTab} onTabChange={setPreviewTab} username={username} avatarUrl={avatarUrl} postThumb={postThumb} caption={postCaption} sampleComment={keywords[0] ?? ""} dmTriggerEnabled={triggerFields.dmTriggerEnabled} publicReplyEnabled={publicReplyEnabled} publicReplyMessage={publicReplyMessages.find((m) => m.trim()) ?? ""} openingDmEnabled={openingDmEnabled} openingDmMessage={openingDmMessage} openingDmButtonLabel={openingDmButtonLabel} revealMessage={dmMessage} hasLink={!!trackedDestinationUrl.trim()} linkButtonLabel={linkButtonLabel} linkUrl={trackedDestinationUrl.trim() || undefined} hasSecondLink={!!secondaryDestinationUrl.trim()} secondLinkButtonLabel={secondaryButtonLabel} requireFollow={requireFollow} followPromptMessage={followPromptMessage} followPromptButtonLabel={followPromptButtonLabel} followUpEnabled={followUpEnabled} followUpMessage={followUpMessage} followUpDelayMinutes={followUpDelayMinutes} />} error={error} saving={saving} editing={mode === "edit"} validate={(step) => { const issue = validateCampaignDraft(draft, step); setError(issue ? t(issue) : null); return !issue; }} onCancel={() => router.push("/campaigns")} onSave={() => void handleSubmit(isActive)} />;
  }

  return (
    <div className="space-y-6">
      {importQueue && (
        <div className="rounded border border-accent/30 bg-accent/5 px-4 py-3 text-sm">
          <span className="font-medium text-foreground">
            {t("Importing {current} of {total}.", { current: importTotal - importQueue.length + 1, total: importTotal })}
          </span>{" "}
          <span className="text-muted">
            {t("Fields are prefilled from your CSV. Pick the reel, edit anything, and save to load the next one — or Skip if you don’t want this one.")}
          </span>
        </div>
      )}

      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          {mode === "edit" ? (
            <>
              <span className="truncate text-sm font-semibold text-foreground">
                {name || t("Untitled campaign")}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-xs font-semibold ${
                  isActive ? "bg-success/15 text-success" : "bg-zinc-500/15 text-muted"
                }`}
              >
                {isActive ? t("LIVE") : t("PAUSED")}
              </span>
            </>
          ) : (
            <span className="text-sm text-muted">{t("New campaign")}</span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {importQueue && (
            <button
              type="button"
              onClick={skipRow}
              disabled={saving}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50"
            >
              {importQueue.length > 1 ? t("Skip") : t("Skip & finish")}
            </button>
          )}
          {mode === "edit" &&
            (isActive ? (
              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={saving}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50"
              >
                {t("Stop")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSubmit(true)}
                disabled={saving}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50"
              >
                {t("Go Live")}
              </button>
            ))}
          <button
            type="button"
            onClick={() => handleSubmit(mode === "new" ? true : isActive)}
            disabled={saving}
            className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? t("Saving…") : mode === "new" ? t("Go Live") : t("Save changes")}
          </button>
        </div>
      </div>

      {/* min-w-0 on the cells: a grid item defaults to min-width:auto, so a
          long string widens the whole page instead of wrapping. */}
      <div className="grid gap-6 lg:grid-cols-[300px_1fr] lg:gap-8">
      {/* Left: controls */}
      <div className="space-y-8 min-w-0">
        {error && (
          <div className="rounded border border-error/20 bg-error/10 p-3 text-sm text-error">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <label className="text-sm font-semibold text-foreground">
            {t("Campaign name")}{" "}
            <span className="font-normal text-muted">{t("(optional)")}</span>
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("e.g. YC referral")}
            className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
            maxLength={100}
          />
          {accounts.length > 1 && (
            <div className="pt-2">
              <AccountSelect
                accounts={accounts}
                value={selectedAccountId}
                onChange={(id) => {
                  setSelectedAccountId(id);
                  setPostId(null);
                  setPostUrl(null);
                  setPostThumb(null);
                }}
                includeAll={false}
                label={t("Instagram account")}
              />
            </div>
          )}
        </div>

        <Section title={t("Campaign trigger")}>
          <Radio
            checked={triggerScope === "specific"}
            onSelect={() => changeTriggerScope("specific")}
          >
            {t("a specific post or reel")}
          </Radio>
          {triggerScope === "specific" && (
            <div className="rounded-lg border border-border p-2">
              <PostPicker
                selectedPostId={postId}
                instagramAccountId={selectedAccountId}
                usedPostIds={usedPosts}
                onSelect={handlePostSelect}
              />
            </div>
          )}
          <Radio
            checked={triggerScope === "any"}
            onSelect={() => changeTriggerScope("any")}
          >
            {t("any post or reel")}
          </Radio>
          <Radio
            checked={triggerScope === "next"}
            onSelect={() => changeTriggerScope("next")}
          >
            {t("next post or reel")}
          </Radio>
          <Radio checked={isStory} onSelect={() => changeTriggerScope("story")}>{t("Text reply to a specific Story")}</Radio>
          <Radio checked={isDirect} onSelect={() => changeTriggerScope("dm")}>{t("Only incoming DMs")}</Radio>
          {isStory && storySettings}
        </Section>

        <Section title={t(isStory ? "And this reply has" : "And this comment has")}>
          <Radio
            checked={matchMode === "specific"}
            onSelect={() => setMatchMode("specific")}
          >
            {t("a specific word or words")}
          </Radio>
          {matchMode === "specific" && (
            <div className="space-y-1">
              <input
                value={keywordText}
                onChange={(e) => setKeywordText(e.target.value)}
                placeholder={t("Enter a word or multiple")}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
              />
              <p className="text-xs text-muted">{t("Use commas to separate words")}</p>
            </div>
          )}
          <Radio
            checked={matchMode === "any"}
            onSelect={() => setMatchMode("any")}
          >
            {t("any word")}
          </Radio>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <span className="text-sm text-foreground">
              {t("also reply when someone DMs")}{" "}
              {matchMode === "any" ? t("anything") : t("these words")}
            </span>
            <Toggle
              on={triggerFields.dmTriggerEnabled}
              disabled={isStory}
              onToggle={() => setDmTriggerEnabled(!dmTriggerEnabled)}
            />
          </div>
          {!isStory && dmTriggerEnabled && (
            <p className="text-xs text-muted">
              {matchMode === "any"
                ? t("Every DM to this account gets the reply below — use with care.")
                : t("A DM containing any of these words gets the same reply, no comment needed.")}
            </p>
          )}
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
            <span className="text-sm text-foreground">
              {t("reply to their comments under the post")}
            </span>
            <Toggle
              on={publicReplyEnabled}
              disabled={isStory}
              onToggle={() => setPublicReplyEnabled(!publicReplyEnabled)}
            />
          </div>
          {publicReplyEnabled && (
            <div className="space-y-2">
              {publicReplyMessages.map((msg, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={msg}
                    onChange={(e) =>
                      setPublicReplyMessages((prev) =>
                        prev.map((m, idx) => (idx === i ? e.target.value : m))
                      )
                    }
                    placeholder={t("Sent you a DM! 📩")}
                    maxLength={1000}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                  />
                  {publicReplyMessages.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPublicReplyMessages((prev) =>
                          prev.filter((_, idx) => idx !== i)
                        )
                      }
                      className="shrink-0 px-2 text-muted hover:text-error"
                      aria-label={t("Remove reply")}
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
              {publicReplyMessages.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    setPublicReplyMessages((prev) => [...prev, ""])
                  }
                  className="text-xs font-medium text-accent hover:underline"
                >
                  {t("+ Add another reply")}
                </button>
              )}
              <p className="text-xs text-muted">
                {t("One is picked at random each time, so replies don't look identical.")}
              </p>
            </div>
          )}
        </Section>

        <Section title={t("They will get")}>
          <div className="rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-foreground">{t("an opening DM")}</span>
              <Toggle
                on={openingDmEnabled}
                disabled={isStory}
                onToggle={() => setOpeningDmEnabled(!openingDmEnabled)}
              />
            </div>
            {openingDmEnabled && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={openingDmMessage}
                  onChange={(e) => setOpeningDmMessage(e.target.value)}
                  placeholder={t("Hey there! I'm so happy you're here 😊")}
                  rows={3}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
                  maxLength={1000}
                />
                <input
                  value={openingDmButtonLabel}
                  onChange={(e) => setOpeningDmButtonLabel(e.target.value)}
                  placeholder={t("Send me the link")}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                  maxLength={64}
                />
              </div>
            )}
          </div>
          <div className="mt-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-foreground">
                {t("a follow requirement first")}
              </span>
              <Toggle
                on={requireFollow}
                onToggle={() => setRequireFollow(!requireFollow)}
              />
            </div>
            {requireFollow && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={followPromptMessage}
                  onChange={(e) => setFollowPromptMessage(e.target.value)}
                  placeholder={t("quick favor before i send your link. i don't make any money from this, it's free. if you want to support me, just don't unfollow after, and star the repo on github if it helps you. tap the button once you're following and i'll send it over")}
                  rows={3}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
                  maxLength={1000}
                />
                <input
                  value={followPromptButtonLabel}
                  onChange={(e) => setFollowPromptButtonLabel(e.target.value)}
                  placeholder={t("i'm following")}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                  maxLength={20}
                />
                <p className="text-xs text-muted">
                  {t("We send the link only when Instagram confirms the follow. If verification is unavailable, the link stays protected and they can try again with the button.")}
                </p>
              </div>
            )}
          </div>
        </Section>

        <Section title={t("And then, they will get")}>
          <div className="rounded-lg border border-border p-3 space-y-2">
            <span className="text-sm text-foreground">{t("a DM with a link")}</span>
            <textarea
              value={dmMessage}
              onChange={(e) => setDmMessage(e.target.value)}
              placeholder={t("Write a message")}
              rows={3}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
              maxLength={1000}
            />
            {linkOpen ? (
              <div className="space-y-2">
                <input
                  value={trackedDestinationUrl}
                  onChange={(e) => setTrackedDestinationUrl(e.target.value)}
                  onBlur={ensureLinkToken}
                  placeholder="https://yourlink.com/offer"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                />
                <input
                  value={linkButtonLabel}
                  onChange={(e) => setLinkButtonLabel(e.target.value)}
                  placeholder={t("Button label (e.g. Open link)")}
                  maxLength={20}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                />
                {secondLinkOpen ? (
                  <div className="space-y-2 border-t border-border pt-2">
                    <input
                      value={secondaryDestinationUrl}
                      onChange={(e) => setSecondaryDestinationUrl(e.target.value)}
                      placeholder="https://yourlink.com/second"
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                    />
                    <input
                      value={secondaryButtonLabel}
                      onChange={(e) => setSecondaryButtonLabel(e.target.value)}
                      placeholder={t("Second button label")}
                      maxLength={20}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSecondLinkOpen(true)}
                    className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-foreground"
                  >
                    {t("+ Add A Second Link")}
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setLinkOpen(true)}
                className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-foreground"
              >
                {t("+ Add A Link")}
              </button>
            )}
            <p className="text-xs text-muted">
              {"{link}"} {t("inserts the tracked link;")} {"{username}"} {t("personalizes.")}
            </p>
          </div>
          <div className="mt-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-foreground">
                {t("a follow-up thank-you message")}
              </span>
              <Toggle
                on={followUpEnabled}
                onToggle={() => setFollowUpEnabled(!followUpEnabled)}
              />
            </div>
            {followUpEnabled && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={followUpMessage}
                  onChange={(e) => setFollowUpMessage(e.target.value)}
                  placeholder={t("Btw just wanted to say thanks for following me, I appreciate the support 🙌")}
                  rows={3}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
                  maxLength={1000}
                />
                <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                  <span className="text-xs text-muted">{t("Send it")}</span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={followUpDelayMinutes}
                    onChange={(e) =>
                      setFollowUpDelayMinutes(
                        Math.max(0, Math.min(1440, Math.floor(Number(e.target.value) || 0)))
                      )
                    }
                    className="w-20 rounded-lg border border-border bg-surface px-2 py-1 text-sm text-foreground focus:border-accent/40 focus:outline-none"
                  />
                  <span className="text-xs text-muted">
                    {t("minutes after the link")}
                  </span>
                </div>
                <p className="text-xs text-muted">
                  {followUpDelayMinutes > 0
                    ? t("Sent {minutes} min after they tap through.", { minutes: followUpDelayMinutes })
                    : t("Sent right after they tap through.")}
                  {" {username}"} {t("personalizes it. Max 24 hours, to stay inside Instagram's messaging window.")}
                </p>
              </div>
            )}
          </div>
        </Section>
      </div>

      {/* Right: preview */}
      <div>
        <p className="mb-4 text-sm text-muted">{t("Preview")}</p>
        <div className="flex min-w-0 justify-center lg:sticky lg:top-6 lg:block">
          <CampaignPreview
            tab={previewTab}
            onTabChange={setPreviewTab}
            username={username}
            avatarUrl={avatarUrl}
            postThumb={postThumb}
            caption={postCaption}
            sampleComment={keywords[0] ?? ""}
            dmTriggerEnabled={triggerFields.dmTriggerEnabled}
            publicReplyEnabled={publicReplyEnabled}
            publicReplyMessage={publicReplyMessages.find((m) => m.trim()) ?? ""}
            openingDmEnabled={openingDmEnabled}
            openingDmMessage={openingDmMessage}
            openingDmButtonLabel={openingDmButtonLabel}
            revealMessage={dmMessage}
            hasLink={Boolean(trackedDestinationUrl.trim())}
            linkButtonLabel={linkButtonLabel || "Open link"}
            linkUrl={trackedDestinationUrl.trim() || undefined}
            hasSecondLink={
              secondLinkOpen && Boolean(secondaryDestinationUrl.trim())
            }
            secondLinkButtonLabel={secondaryButtonLabel || "Open link"}
            requireFollow={requireFollow}
            followPromptMessage={followPromptMessage}
            followPromptButtonLabel={followPromptButtonLabel || "i'm following"}
            followUpEnabled={followUpEnabled}
            followUpMessage={followUpMessage}
            followUpDelayMinutes={followUpDelayMinutes}
          />
        </div>
      </div>
      </div>
    </div>
  );
}
