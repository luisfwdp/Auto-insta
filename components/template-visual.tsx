import Image from "next/image";
import Link from "next/link";
import type { I18n } from "@/lib/i18n";
import type { CampaignTemplate } from "@/lib/templates/campaign-templates";

export function TemplateHeader({ t }: Pick<I18n, "t">) {
  return (
    <header className="border-b border-white/10">
      <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <Link href="/" aria-label="PING CHAT">
          <Image src="/brand/ping-chat/logo-horizontal.svg" alt="PING CHAT" width={150} height={40} priority />
        </Link>
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href="/pricing" className="text-[#C5C5C5] hover:text-white">{t("Pricing plans")}</Link>
          <Link href="/login" className="rounded-lg border border-white/30 px-4 py-2 hover:bg-white/10">{t("Sign in")}</Link>
        </nav>
      </div>
    </header>
  );
}

export function templateTriggerLabel(template: CampaignTemplate, t: I18n["t"]) {
  const trigger = template.example?.trigger;
  return t(trigger === "story" ? "Story reply" : trigger === "dm" ? "Incoming DM" : "Post or Reel comment");
}

export default function TemplateVisual({ template, t }: { template: CampaignTemplate; t: I18n["t"] }) {
  const example = template.example;
  const replies = [
    example?.opening,
    example?.follow,
    { message: template.privateReplyPreview, button: example?.linkButton },
  ];

  return (
    <figure className="min-w-0 space-y-4 rounded-3xl border border-white/15 bg-[#141414] p-5 shadow-xl shadow-black/30 sm:p-6">
      <figcaption className="border-b border-white/10 pb-4 text-sm font-semibold text-[#C5C5C5]">
        {t("Conversation example")}
      </figcaption>
      <ol className="space-y-3 text-sm leading-relaxed">
        <li className="ml-auto w-fit max-w-full rounded-2xl rounded-tr-sm bg-[#C7FF2F] px-4 py-2 text-[#0B0B0B]">
          <span className="block text-xs font-medium">{templateTriggerLabel(template, t)}</span>
          <strong className="break-words" lang={example ? "pt-BR" : "en"}>{template.triggerExample}</strong>
        </li>
        {replies.map((reply) => reply && (
          <li key={reply.message} className="mr-8 w-fit max-w-full rounded-2xl rounded-tl-sm bg-[#232323] px-4 py-3 [overflow-wrap:anywhere]" lang={example ? "pt-BR" : "en"}>
            <p>{reply.message}</p>
            {reply.button && (
              <span className="mt-2 block rounded-lg bg-[#373737] px-3 py-1.5 text-center font-semibold text-[#E1FF96]">{reply.button}</span>
            )}
          </li>
        ))}
      </ol>
    </figure>
  );
}
