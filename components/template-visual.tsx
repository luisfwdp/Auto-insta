import type { I18n } from "@/lib/i18n";
import ui from "@/components/ui/ui.module.css";
import type { CampaignTemplate } from "@/lib/templates/campaign-templates";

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
    <figure className={`${ui.card} space-y-4`}>
      <figcaption className="border-b border-[var(--cp-border)] pb-4 text-sm font-semibold text-[var(--cp-text-muted)]">
        {t("Conversation example")}
      </figcaption>
      <ol className="space-y-3 text-sm leading-relaxed">
        <li className="ml-auto w-fit max-w-full rounded-2xl rounded-tr-sm bg-[var(--cp-action)] px-4 py-2 text-[var(--cp-on-action)]">
          <span className="block text-xs font-medium">{templateTriggerLabel(template, t)}</span>
          <strong className="break-words" lang={example ? "pt-BR" : "en"}>{template.triggerExample}</strong>
        </li>
        {replies.map((reply) => reply && (
          <li key={reply.message} className="mr-8 w-fit max-w-full rounded-2xl rounded-tl-sm bg-[var(--cp-surface-hover)] px-4 py-3 [overflow-wrap:anywhere]" lang={example ? "pt-BR" : "en"}>
            <p>{reply.message}</p>
            {reply.button && (
              <span className="mt-2 block rounded-lg bg-[var(--cp-background)] px-3 py-1.5 text-center font-semibold text-[var(--cp-neon)]">{reply.button}</span>
            )}
          </li>
        ))}
      </ol>
    </figure>
  );
}
