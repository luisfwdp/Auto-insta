import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import TemplateVisual, { templateTriggerLabel } from "@/components/template-visual";
import ui from "@/components/ui/ui.module.css";
import { getBaseUrl } from "@/lib/env";
import { getI18n } from "@/lib/i18n/server";
import {
  getCampaignTemplate,
  getCampaignTemplateSlugs,
  PORTUGUESE_CAMPAIGN_TEMPLATES,
} from "@/lib/templates/campaign-templates";

type TemplatePageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getCampaignTemplateSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: TemplatePageProps): Promise<Metadata> {
  const { slug } = await params;
  const template = getCampaignTemplate(slug);
  if (!template) notFound();

  return {
    title: `${template.title} | PING CHAT`,
    description: template.summary,
    alternates: { canonical: new URL(`/templates/${template.slug}`, getBaseUrl()).href },
  };
}

export default async function TemplateDetailPage({ params }: TemplatePageProps) {
  const { slug } = await params;
  const template = getCampaignTemplate(slug);
  if (!template) notFound();

  const { t } = await getI18n();
  const language = template.example ? "pt-BR" : "en";
  const related = PORTUGUESE_CAMPAIGN_TEMPLATES.filter((item) => item.slug !== slug);

  return (
    <main className="mx-auto max-w-6xl px-5 py-9 sm:px-8 sm:py-12">
      <Link href="/templates" className="text-sm font-semibold text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]">
        {t("Back to templates")}
      </Link>
      <div className="mb-12 mt-6 grid items-start gap-8 lg:grid-cols-2">
        <section>
          <p className="text-sm font-semibold text-[var(--cp-neon)]">{templateTriggerLabel(template, t)}</p>
          <h1 className="mt-3 text-4xl font-bold leading-tight tracking-tight sm:text-5xl" lang={language}>{template.title}</h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-[var(--cp-text-muted)]" lang={language}>{template.summary}</p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-sm text-[var(--cp-text-muted)]">{t("Keywords")}</span>
            {template.keywords.map((word) => (
              <strong key={word} className="rounded-lg bg-[var(--cp-surface-hover)] px-3 py-1 text-sm" lang={language}>{word}</strong>
            ))}
          </div>
          <Link href={`/login?template=${template.slug}`} className={`${ui.button} ${ui.primary} mt-7`}>
            {t("Use this template")}
          </Link>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-[var(--cp-text-muted)]">
            {t("The editor fills in the example. Review it before activating your campaign.")}
          </p>
        </section>
        <TemplateVisual template={template} t={t} />
      </div>

      <section className={`${ui.card} max-w-3xl`}>
        <h2 className="text-2xl font-bold">{t("Setup steps")}</h2>
        <ol className="mt-4 list-decimal space-y-3 pl-5 leading-relaxed text-[var(--cp-text-muted)] marker:font-bold marker:text-[var(--cp-neon)]" lang={language}>
          {template.playbook.map((step) => <li key={step} className="pl-1">{step}</li>)}
        </ol>
      </section>

      <section className="mt-10">
        <h2 className="text-2xl font-bold">{t("More templates")}</h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-3">
          {related.map((item) => (
            <li key={item.slug}>
              <Link href={`/templates/${item.slug}`} className="block rounded-[var(--cp-radius-md)] border border-[var(--cp-border)] p-4 font-semibold hover:bg-[var(--cp-surface-hover)]" lang="pt-BR">
                {item.title}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
