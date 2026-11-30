import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { criapingInter } from "@/app/fonts/criaping";
import LanguageSwitcher from "@/components/language-switcher";
import { I18nProvider } from "@/lib/i18n/provider";
import { getI18n } from "@/lib/i18n/server";
import { CopyText } from "./copy-text";
import styles from "./guide.module.css";

const endpoint = "https://www.pingchatbr.app/api/mcp";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("Connect ChatGPT and Claude to PING CHAT"),
    description: t("Create Instagram campaign drafts in PING CHAT by asking ChatGPT or Claude."),
    alternates: { canonical: new URL("/docs/mcp", endpoint) },
  };
}

export default async function McpGuide() {
  const { locale, t } = await getI18n();
  const copyLabels = { copy: t("Copy"), copied: t("Copied!"), failed: t("Select the text to copy it.") };

  return (
    <I18nProvider locale={locale}>
      <div className={`${styles.page} ${criapingInter.className}`}>
        <header className={styles.header}>
          <Link href="/" aria-label="PING CHAT">
            <Image src="/brand/ping-chat/logo-horizontal.svg" alt="PING CHAT" width={190} height={50} priority />
          </Link>
          <div className={styles.headerActions}>
            <LanguageSwitcher />
            <Link href="/login">{t("Sign in")}</Link>
          </div>
        </header>
        <main className={styles.main}>
          <h1>{t("Connect ChatGPT and Claude to PING CHAT")}</h1>
          <p className={styles.intro}>{t("Create Instagram campaign drafts in PING CHAT by asking ChatGPT or Claude.")}</p>
          <section className={styles.endpoint} aria-labelledby="mcp-address">
            <h2 id="mcp-address">{t("MCP server URL")}</h2>
            <CopyText value={endpoint} labels={copyLabels} />
            <p>{t("Connect your professional Instagram account in PING CHAT first. Use a workspace where you are an owner or admin to create campaigns.")}</p>
          </section>
          <div className={styles.grid}>
            <section className={styles.card} aria-labelledby="chatgpt">
              <h2 id="chatgpt">ChatGPT</h2>
              <p>{t("On ChatGPT web, custom connections with write actions require an eligible Business, Enterprise or Edu workspace. Ask your workspace admin if the option is missing.")}</p>
              <ol>
                <li>{t("Open Plugins, select + and choose Add custom MCP server. In the legacy interface, open Settings → Apps → Create.")}</li>
                <li>{t("Name it PING CHAT, paste the server URL and select OAuth with dynamic registration if prompted.")}</li>
                <li>{t("Sign in to PING CHAT, select your workspace and authorize access. Create the connection and install or enable it for your account.")}</li>
                <li>{t("In a new conversation, type @ and select PING CHAT before sending your request.")}</li>
              </ol>
              <a href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt">{t("Official ChatGPT instructions")}</a>
            </section>
            <section className={styles.card} aria-labelledby="claude">
              <h2 id="claude">Claude</h2>
              <p>{t("Claude Free supports one custom connector. In Team or Enterprise, an organization owner may need to add it first.")}</p>
              <ol>
                <li>{t("Open Customize → Connectors, select + Add and choose a custom connector for the web.")}</li>
                <li>{t("Name it PING CHAT and paste the server URL. If Claude asks for an OAuth client, select Register automatically.")}</li>
                <li>{t("Select Connect, sign in to PING CHAT, choose your workspace and authorize access.")}</li>
                <li>{t("In a conversation, open + → Connectors and enable PING CHAT.")}</li>
              </ol>
              <a href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp">{t("Official Claude instructions")}</a>
            </section>
          </div>
          <section className={styles.example} aria-labelledby="campaign-request">
            <h2 id="campaign-request">{t("Ask for your first campaign")}</h2>
            <p>{t("Replace the example profile and links with your own. You can write in Portuguese.")}</p>
            <CopyText multiline value={t("In PING CHAT, create a campaign for @myprofile. Use this Reel: https://www.instagram.com/reel/EXAMPLE/. When someone comments PAGODE, send a DM with the button Listen to the playlist, linking to https://example.com/playlist. Send me the link to review the draft.")} labels={copyLabels} />
            <p>{t("The assistant saves a draft and returns a link to review it. Check the trigger, message and links, then activate it in PING CHAT. Active campaigns respond to new eligible interactions.")}</p>
            <h3>{t("When you want replies to DMs or a Story")}</h3>
            <p>{t("Ask for a keyword in direct messages or paste the link to your active Instagram Story and say what should trigger the reply.")}</p>
            <Link href="/campaigns">{t("Campaigns")}</Link>
          </section>
          <section className={styles.example} aria-labelledby="mcp-help">
            <h2 id="mcp-help">{t("If the assistant cannot create a draft")}</h2>
            <p>{t("Check that PING CHAT is enabled in the conversation, that you connected the correct workspace, and that you authorized campaign creation. Reconnect the connector if its connection has expired.")}</p>
            <Link href="/settings">{t("Open PING CHAT settings")}</Link>
          </section>
        </main>
      </div>
    </I18nProvider>
  );
}
