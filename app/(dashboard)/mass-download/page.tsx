"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/provider";

const counts = [10, 20, 50, 100, 200];
const idKey = "ping-chat-mass-download-extension-id";
const configuredId = process.env.NEXT_PUBLIC_MASS_DOWNLOAD_EXTENSION_ID || "lknkdoaagklkhnndakkkpnagifepmjdc";
const idPattern = /^[a-p]{32}$/;
const postPattern = /^\/(?:(?:[A-Za-z0-9_.]{1,30})\/)?(reel|p|tv)\/([A-Za-z0-9_-]{3,32})\/?$/;
const profilePattern = /^\/([A-Za-z0-9_.]{1,30})(?:\/reels)?\/?$/i;
const reserved = new Set([
  "about", "accounts", "api", "challenge", "developer", "direct", "explore",
  "legal", "p", "privacy", "reel", "reels", "stories", "tv", "web",
]);
const platforms = ["Instagram", "YouTube"] as const;

type DownloadWindow = Window & {
  chrome?: {
    runtime?: {
      lastError?: { message?: string };
      sendMessage?: (
        extensionId: string,
        message: { type: string; url: string; count: number },
        callback: (response?: { ok?: boolean }) => void,
      ) => void;
    };
  };
};

function readTarget(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (["www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"].includes(url.hostname)) {
      const video = url.hostname === "youtu.be" ? url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1]
        : url.pathname === "/watch" ? url.searchParams.get("v")
        : url.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})\/?$/)?.[1];
      return video && /^[A-Za-z0-9_-]{11}$/.test(video)
        ? { platform: "YouTube" as const, direct: true, url: "https://www.youtube.com/watch?v=" + video }
        : null;
    }
    if (!["instagram.com", "www.instagram.com"].includes(url.hostname)) return null;
    const post = url.pathname.match(postPattern);
    if (!post) {
      const username = url.pathname.match(profilePattern)?.[1].toLowerCase();
      if (!username || reserved.has(username) || !/[a-z0-9_]/.test(username)) return null;
    }
    const path = post ? "/" + post[1] + "/" + post[2] + "/" : url.pathname;
    return { platform: "Instagram" as const, direct: Boolean(post), url: "https://www.instagram.com" + path };
  } catch {
    return null;
  }
}

export default function MassDownloadPage() {
  const { t } = useI18n();
  const [link, setLink] = useState("");
  const [platform, setPlatform] = useState<(typeof platforms)[number]>("Instagram");
  const [count, setCount] = useState(10);
  const [status, setStatus] = useState<"ready" | "link" | "extension" | "opening" | "opened">("ready");
  const idField = useRef<HTMLInputElement>(null);
  const settings = useRef<HTMLDetailsElement>(null);
  const target = readTarget(link);
  const youtube = platform === "YouTube";

  useEffect(() => {
    try {
      const saved = localStorage.getItem(idKey);
      if (idField.current && saved) idField.current.value = saved;
    } catch {
      // The field also works when browser storage is unavailable.
    }
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) {
      setStatus("link");
      return;
    }
    const overriddenId = idField.current?.value.trim();
    const id = overriddenId || configuredId || "";
    const runtime = (window as DownloadWindow).chrome?.runtime;
    if (!idPattern.test(id) || !runtime?.sendMessage) {
      if (settings.current) settings.current.open = true;
      setStatus("extension");
      return;
    }
    try {
      if (overriddenId) localStorage.setItem(idKey, overriddenId);
      else localStorage.removeItem(idKey);
    } catch {
      // Sending a request is independent of browser storage.
    }

    setStatus("opening");
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (!ok && settings.current) settings.current.open = true;
      setStatus(ok ? "opened" : "extension");
    };
    const timeout = window.setTimeout(() => finish(false), 8000);
    try {
      runtime.sendMessage(id, {
        type: "PING_CHAT_MASS_DOWNLOAD_V1",
        url: target.url,
        count: target.direct ? 1 : count,
      }, (response) => finish(!runtime.lastError && response?.ok === true));
    } catch {
      finish(false);
    }
  }

  const message = {
    ready: "",
    link: youtube ? t("Enter a YouTube video link.") : t("Enter an Instagram profile, Reel, or post link."),
    extension: t("Install or reload the Chrome extension, check its ID, and try again."),
    opening: t("Opening the Chrome extension…"),
    opened: t("Confirm the download in the Chrome extension."),
  }[status];

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Ping Chat Mass Download</h1>
        <p className="text-sm text-muted sm:text-base">
          {t("Download Instagram Reels and posts or a YouTube video in its highest available resolution.")}
        </p>
      </header>

      <form onSubmit={submit} className="space-y-5 rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("Video platform")}>
          {platforms.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={platform === entry}
              disabled={status === "opening"}
              onClick={() => {
                if (platform === entry) return;
                setPlatform(entry);
                setLink("");
                setStatus("ready");
              }}
              className="min-h-11 rounded-md border border-border px-4 text-sm font-medium aria-pressed:border-[#C7FF2F] aria-pressed:text-[#C7FF2F] disabled:opacity-60"
            >
              {entry}
            </button>
          ))}
        </div>
        <div className="space-y-2">
          <label htmlFor="mass-download-url" className="block text-sm font-medium">{youtube ? t("YouTube link") : t("Instagram link")}</label>
          <input
            id="mass-download-url"
            type="url"
            required
            maxLength={2048}
            placeholder={youtube ? "https://www.youtube.com/watch?v=…" : "https://www.instagram.com/…"}
            value={link}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setLink(value);
              const source = readTarget(value)?.platform;
              if (source) setPlatform(source);
              if (status !== "opening") setStatus("ready");
            }}
            disabled={status === "opening"}
            className="min-h-11 w-full rounded-md border border-border bg-background px-3 text-sm"
          />
        </div>

        {!youtube && !target?.direct && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("Number of Reels")}</legend>
            <div className="flex flex-wrap gap-2">
              {counts.map((amount) => (
                <label key={amount} className="cursor-pointer">
                  <input
                    type="radio"
                    name="mass-download-count"
                    value={amount}
                    checked={count === amount}
                    onChange={() => setCount(amount)}
                    className="peer sr-only"
                  />
                  <span className="grid min-h-11 min-w-14 place-items-center rounded-md border border-border px-3 text-sm peer-checked:border-[#C7FF2F] peer-checked:bg-[#C7FF2F] peer-checked:font-semibold peer-checked:text-[#0B0B0B] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
                    {amount}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <button
          type="submit"
          disabled={status === "opening"}
          className="min-h-11 rounded-md bg-[#C7FF2F] px-4 text-sm font-semibold text-[#0B0B0B] disabled:opacity-60"
        >
          {youtube ? t("Download YouTube video") : t("Open in Chrome extension")}
        </button>

        {message && <p role="status" className="text-sm">{message}</p>}

        <details ref={settings} className="border-t border-border pt-4 text-sm">
          <summary className="cursor-pointer font-medium">{t("Set up the Chrome extension")}</summary>
          <p className="mb-3 mt-2 text-muted">
            {t("Copy the ID for Ping Chat Mass Download from chrome://extensions.")}
          </p>
          <label htmlFor="mass-download-extension-id" className="mb-2 block font-medium">
            {t("Chrome extension ID")}
          </label>
          <input
            ref={idField}
            id="mass-download-extension-id"
            autoComplete="off"
            spellCheck={false}
            maxLength={32}
            placeholder={configuredId || undefined}
            className="min-h-11 w-full max-w-md rounded-md border border-border bg-background px-3 font-mono"
          />
        </details>
      </form>
    </main>
  );
}
