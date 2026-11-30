"use client";

/**
 * Sidebar Navigation
 *
 * Text-only nav with active state and workspace section.
 */

import LanguageSwitcher from "@/components/language-switcher";
import { useI18n } from "@/lib/i18n/provider";
import Link from "next/link";
import Image from "next/image";
import { zernioLink } from "@/lib/zernio-links";
import { usePathname } from "next/navigation";
import LogoutButton from "@/components/logout-button";
import WorkspaceSwitcher from "@/components/workspace-switcher";

const navItems = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Overview", href: "/overview" },
  { label: "Inbox", href: "/inbox" },
  { label: "Campaigns", href: "/campaigns" },
  { label: "Scheduling", href: "/scheduling" },
  { label: "Speed Post", href: "/speed-post" },
  { label: "Mass Download", href: "/mass-download" },
  { label: "DM Logs", href: "/logs" },
  { label: "Settings", href: "/settings" },
  { label: "Billing and subscription", href: "/billing" },
  { label: "Diagnostics", href: "/diagnostics" },
] as const;

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceName: string;
  newDesign?: boolean;
}

export default function Sidebar({
  isOpen,
  onClose,
  workspaceName,
  newDesign = false,
}: SidebarProps) {
  const { t } = useI18n();
  const pathname = usePathname();

  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <button
          type="button"
          aria-label={t("Close menu")}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`
          fixed top-0 left-0 z-50 h-dvh w-64 max-w-[85vw] shrink-0 border-r flex flex-col
          transition-transform duration-200 ease-out
          lg:h-full lg:translate-x-0 lg:static lg:z-auto
          ${isOpen ? "translate-x-0" : "-translate-x-full"}
          ${newDesign ? "bg-[#1A1A1A] border-[#494949]" : "bg-surface border-border"}
        `}
      >
        {/* Same reason as the top bar: the drawer is full height, so the
            wordmark would otherwise land under the status bar. */}
        <div
          className={`px-6 py-5 border-b ${newDesign ? "border-[#494949]" : "border-border"}`}
          style={{ paddingTop: "calc(1.25rem + env(safe-area-inset-top))" }}
        >
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/dashboard"
              className={newDesign ? "block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C7FF2F]" : "text-base font-semibold"}
              aria-label={newDesign ? "PING CHAT dashboard" : undefined}
            >
              {newDesign ? (
                <Image
                  src="/brand/ping-chat/logo-horizontal.svg"
                  alt="PING CHAT by Creator Lab School"
                  width={195}
                  height={52}
                  priority
                  className="h-auto w-[168px]"
                />
              ) : "PING CHAT"}
            </Link>
            <button type="button" onClick={onClose} className="min-h-11 min-w-11 rounded border border-[#828282] lg:hidden" aria-label={t("Close menu")}>×</button>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-current={isActive ? "page" : undefined}
                className={`
                  block px-3 py-2.5 rounded text-sm
                  ${
                    isActive
                      ? newDesign ? "bg-[#C7FF2F] text-[#0B0B0B] font-semibold" : "bg-surface-hover text-foreground font-medium"
                      : newDesign ? "text-[#B5B5B5] hover:text-[#F5F5F5] hover:bg-[#252525]" : "text-muted hover:text-foreground hover:bg-surface-hover"
                  }
                `}
              >
                {t(item.label)}
              </Link>
            );
          })}
        </nav>

        <div className={`px-5 py-4 border-t ${newDesign ? "border-[#494949]" : "border-border"}`}>
          <WorkspaceSwitcher />
          <div className="mb-4"><LanguageSwitcher /></div>
          <p className={`text-sm truncate ${newDesign ? "text-[#F5F5F5]" : "text-foreground"}`}>{workspaceName}</p>
          <p className={`text-xs ${newDesign ? "text-[#B5B5B5]" : "text-muted"}`}>{t("Self-hosted")}</p>
          <a
            href={zernioLink({ placement: "sidebar" })}
            target="_blank"
            rel="sponsored noopener noreferrer"
            className="mt-4 flex items-center gap-3 text-xs text-muted hover:text-foreground"
          >
            <span>{t("Supported by")}</span>
            <Image
              src="/brand/zernio-primary.svg"
              alt="Zernio"
              width={64}
              height={20}
              className="m-2"
            />
          </a>
          <LogoutButton newDesign={newDesign} />
        </div>
      </aside>
    </>
  );
}
