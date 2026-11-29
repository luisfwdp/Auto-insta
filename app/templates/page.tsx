import type { Metadata } from "next";
import Link from "next/link";
import TemplateVisual, { TemplateHeader, templateTriggerLabel } from "@/components/template-visual";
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
    <div className="min-h-screen bg-[#0B0B0B] text-[#F5F5F5]">
      <TemplateHeader t={t} />
      <main>
        <section className="border-b border-white/10 bg-[radial-gradient(ellipse_at_top_right,#202a10,transparent_60%)]">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-12 sm:px-8 lg:grid-cols-2 lg:py-20">
            <div>
              <h1 className="max-w-xl text-[clamp(2.5rem,6vw,4.5rem)] font-bold leading-[1.02] tracking-[-0.04em]">
                {t("Instagram automation templates")}
              </h1>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#C5C5C5]">
                {t("Campaign examples in Brazilian Portuguese for Instagram comments, incoming DMs, and text replies to Stories.")}
              </p>
              <a href="#modelos" className="mt-7 inline-flex rounded-xl bg-[#C7FF2F] px-5 py-3 font-bold text-[#0B0B0B] hover:bg-[#D5FF68]">
                {t("See campaign templates")}
              </a>
            </div>
            <div className="space-y-3">
              <p className="text-sm font-semibold text-[#C5C5C5]" lang="pt-BR">{featured.title}</p>
              <TemplateVisual template={featured} t={t} />
            </div>
          </div>
        </section>

        <section id="modelos" aria-labelledby="modelos-title" className="mx-auto max-w-6xl px-5 py-12 sm:px-8 lg:py-16">
          <h2 id="modelos-title" className="text-3xl font-bold tracking-tight">{t("Choose a trigger")}</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {PORTUGUESE_CAMPAIGN_TEMPLATES.map((template) => (
              <article key={template.slug} className="flex min-w-0 flex-col rounded-2xl border border-white/15 bg-[#151515] p-5">
                <p className="text-sm font-semibold text-[#C7FF2F]">{templateTriggerLabel(template, t)}</p>
                <h3 className="mt-3 text-xl font-bold" lang="pt-BR">{template.title}</h3>
                <p className="mt-3 pb-5 leading-relaxed text-[#C5C5C5]" lang="pt-BR">{template.summary}</p>
                <Link href={`/templates/${template.slug}`} aria-label={t("View template: {name}", { name: template.title })} className="mt-auto w-fit rounded-lg border border-white/30 px-4 py-2 text-sm font-semibold hover:bg-white/10">
                  {t("View template")}
                </Link>
              </article>
            ))}
          </div>
          <details className="mt-7 rounded-xl border border-white/15 p-4">
            <summary className="cursor-pointer font-semibold">{t("More examples in English")}</summary>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2" lang="en">
              {CAMPAIGN_TEMPLATES.filter((template) => !template.example).map((template) => (
                <li key={template.slug}><Link className="text-[#C5C5C5] underline hover:text-white" href={`/templates/${template.slug}`}>{template.title}</Link></li>
              ))}
            </ul>
          </details>
        </section>
      </main>
    </div>
  );
}
