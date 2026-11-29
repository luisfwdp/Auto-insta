import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { criapingInter, criapingSora } from "@/app/fonts/criaping";
import ui from "@/components/ui/ui.module.css";
import { getI18n } from "@/lib/i18n/server";
import styles from "./templates.module.css";

export default async function TemplatesLayout({ children }: { children: ReactNode }) {
  const { t } = await getI18n();

  return (
    <div data-design="criaping" className={`${styles.page} ${criapingInter.variable} ${criapingSora.variable}`}>
      <header className="border-b border-[var(--cp-border)]">
        <div className="mx-auto flex min-h-20 max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 sm:px-8">
          <Link href="/">
            <Image className="w-[clamp(8rem,29vw,12.1875rem)]" src="/brand/ping-chat/logo-horizontal.svg" alt="PING CHAT by Creator Lab School" width={195} height={52} priority />
          </Link>
          <nav className="flex flex-wrap items-center gap-3 text-sm font-semibold sm:gap-5">
            <Link href="/pricing" className="text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]">{t("Pricing plans")}</Link>
            <Link href="/login" className={`${ui.button} ${ui.secondary}`}>{t("Sign in")}</Link>
          </nav>
        </div>
      </header>
      {children}
    </div>
  );
}
