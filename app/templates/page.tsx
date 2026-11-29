import type { Metadata } from "next";
import Link from "next/link";
import TemplateVisual, { templateTriggerLabel } from "@/components/template-visual";
import ui from "@/components/ui/ui.module.css";
import { getBaseUrl } from "@/lib/env";
import { getI18n } from "@/lib/i18n/server";
import { CAMPAIGN_TEMPLATES, PORTUGUESE_CAMPAIGN_TEMPLATES } from "@/lib/templates/campaign-templates";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: t("Instagram automation templates | PING CHAT"),
    description: t("Campaign examples in Brazilian Portuguese for Instagram comments, incoming DMs, and text replies to Stories."),
    alternates: { canonical: new URL("/templates", getBaseUrl()).href },
  };
}

export default async function TemplatesPage() {
  const { t } = await getI18n();
  const [featured] = PORTUGUESE_CAMPAIGN_TEMPLATES;

  return (
    <main>
      <section className="border-b border-[var(--cp-border)]">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-12 sm:px-8 lg:grid-cols-2 lg:py-20">
          <div>
            <h1 className="max-w-xl text-[clamp(2.5rem,6vw,4.5rem)] font-bold leading-[1.02] tracking-[-0.04em]">
              {t("Instagram automation templates")}
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-[var(--cp-text-muted)]">
              {t("Campaign examples in Brazilian Portuguese for Instagram comments, incoming DMs, and text replies to Stories.")}
            </p>
            <a href="#modelos" className={`${ui.button} ${ui.primary} mt-7`}>
              {t("See campaign templates")}
            </a>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-semibold text-[var(--cp-text-muted)]" lang="pt-BR">{featured.title}</p>
            <TemplateVisual template={featured} t={t} />
          </div>
        </div>
      </section>

      <section id="modelos" aria-labelledby="modelos-title" className="mx-auto max-w-6xl px-5 py-12 sm:px-8 lg:py-16">
        <h2 id="modelos-title" className="text-3xl font-bold tracking-tight">{t("Choose a trigger")}</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {PORTUGUESE_CAMPAIGN_TEMPLATES.map((template) => (
            <article key={template.slug} className={`${ui.card} flex flex-col`}>
              <p className="text-sm font-semibold text-[var(--cp-neon)]">{templateTriggerLabel(template, t)}</p>
              <h3 className="mt-3 text-xl font-bold" lang="pt-BR">{template.title}</h3>
              <p className="mt-3 pb-5 leading-relaxed text-[var(--cp-text-muted)]" lang="pt-BR">{template.summary}</p>
              <Link href={`/templates/${template.slug}`} aria-label={t("View template: {name}", { name: template.title })} className={`${ui.button} ${ui.secondary} mt-auto w-fit text-sm`}>
                {t("View template")}
              </Link>
            </article>
          ))}
        </div>
        <details className="mt-7 rounded-[var(--cp-radius-md)] border border-[var(--cp-border)] p-4">
          <summary className="cursor-pointer font-semibold">{t("More examples in English")}</summary>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2" lang="en">
            {CAMPAIGN_TEMPLATES.filter((template) => !template.example).map((template) => (
              <li key={template.slug}><Link className="text-[var(--cp-text-muted)] underline hover:text-[var(--cp-text)]" href={`/templates/${template.slug}`}>{template.title}</Link></li>
            ))}
          </ul>
        </details>
      </section>
    </main>
  );
}
