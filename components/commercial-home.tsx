import Image from "next/image";
import Link from "next/link";
import LanguageSwitcher from "@/components/language-switcher";
import { I18nProvider } from "@/lib/i18n/provider";
import { getI18n } from "@/lib/i18n/server";
import { criapingInter } from "@/app/fonts/criaping";
import { BILLING_PLANS, BILLING_PLAN_IDS } from "@/lib/billing/catalog";
import { isBillingSalesEnabled } from "@/lib/billing/sales";

const SIGNUP = "/login?mode=signup";

/**
 * Public sales page. Every claim here is something the product does today;
 * the campaign preview is labelled as an illustrative example and there are no
 * testimonials or usage numbers that were not measured.
 */
export default async function CommercialHome() {
  const { locale, t } = await getI18n();
  const selling = isBillingSalesEnabled();
  const money = (cents: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(cents / 100);
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);

  const proof = [t("Official Meta API"), t("We never ask for your Instagram password"), t("3 days free, no card"), t("Monthly plans, no lock-in")];
  const compare = [
    [t("You answer by hand, hours later."), t("The reply goes out in seconds, day or night.")],
    [t("Links pasted in comments, with no idea who clicked."), t("Tracked links: you see the clicks for each campaign.")],
    [t("Comments forgotten when the post goes viral."), t("Comments made while you were away are picked up too.")],
    [t("Posting reels one by one, every day."), t("Up to 100 reels scheduled at once.")],
  ];
  const steps = [
    [t("Connect your Instagram"), t("Sign in with your email and connect your professional account through Meta's official login. It takes about 2 minutes.")],
    [t("Create the campaign"), t("Choose the post, the keyword and the message with your link. Or reply to any comment on any post.")],
    [t("Let it run"), t("Each comment gets a public reply and a DM with the link. You follow sends and clicks on the dashboard.")],
  ];
  const features = [
    [t("Comment to DM"), t("A keyword in the comments triggers a private message with your link as a button.")],
    [t("Public reply on the comment"), t("Everyone sees that you answered, which invites more people to comment.")],
    [t("Tracked links"), t("Know how many people clicked on each link of each campaign.")],
    [t("Ask for a follow before the link"), t("Optionally release the link only to people who follow your profile.")],
    [t("Contact capture"), t("Ask for name, email and phone before opening the link and build your list.")],
    [t("Scheduling and Speed Post"), t("Schedule posts and queue up to 100 reels with fixed daily times.")],
    [t("Trial Reels"), t("Publish a whole batch as Trial Reels when your account is eligible.")],
    [t("Team and multiple accounts"), t("Invite your team and manage several Instagram accounts, according to your plan.")],
  ];
  const faq = [
    [t("Can my account be blocked?"), t("PING CHAT uses only Meta's official API and respects its sending limits. We do not use bots, scraping or your password, which are the practices that put accounts at risk.")],
    [t("Which accounts work?"), t("Professional Instagram accounts (business or creator). Personal accounts are not supported by Meta's API.")],
    [t("Do I need a card for the trial?"), t("No. The trial lasts 3 days and starts when you activate it. Nothing is charged unless you choose a plan.")],
    [t("How do I pay and cancel?"), t("Plans are monthly and paid through Asaas. You cancel the renewal yourself in the subscription area and keep access until the end of the paid period.")],
    [t("Does it work on posts that are already published?"), t("Yes. You can attach a campaign to a post that is already published, and recent comments are picked up as well.")],
    [t("Is there a limit on messages?"), t("Each plan has a monthly allowance of DMs and publications, shown above. Meta also applies its own limits per account.")],
  ];
  const planNames = { "essential-v1": t("Essential"), "pro-v1": "Pro", "agency-v1": t("Agency") };
  const cta = <Link className="or-button or-button-primary" href={SIGNUP}>{t("Start my 3 free days")}</Link>;

  return <I18nProvider locale={locale}>
    <div className={`or-landing ${criapingInter.className}`} id="top">
      <a className="or-skip" href="#main">{t("Skip to content")}</a>
      <header className="or-header">
        <div className="or-container or-nav">
          <Link href="/" aria-label="PING CHAT"><Image src="/brand/ping-chat/logo-horizontal.svg" alt="PING CHAT by Creator Lab School" width={195} height={52} priority /></Link>
          <nav aria-label={t("Pricing plans")}>
            <a className="or-nav-anchor" href="#how">{t("How it works")}</a>
            <a className="or-nav-anchor" href="#features">{t("Features")}</a>
            <a className="or-nav-anchor" href="#plans">{t("Plans")}</a>
            <Link className="or-nav-anchor" href="/docs/mcp">{t("AI integrations")}</Link>
            <a className="or-nav-anchor" href="#faq">{t("FAQ")}</a>
            <LanguageSwitcher />
            <Link className="or-nav-signin" href="/login">{t("Sign in")}</Link>
            <Link className="or-button or-button-small" href={SIGNUP}>{t("Start free")}</Link>
          </nav>
        </div>
      </header>
      <main id="main">
        <section className="or-container or-hero">
          <div className="or-hero-copy">
            <p className="or-eyebrow">{t("Instagram automation through the official Meta API")}</p>
            <h1>{t("Turn every comment into a private conversation that sells.")}</h1>
            <p className="or-lead">{t("Someone comments a keyword on your post and gets your link by DM in seconds, with a public reply on the comment. No copying and pasting, no lost leads.")}</p>
            <div className="or-actions">{cta}<Link className="or-text-link" href="/pricing">{t("See plans and prices")}</Link></div>
            <p className="or-hero-note">{t("No card to start. Cancel whenever you want.")}</p>
          </div>
          <figure className="or-preview">
            <div className="or-preview-top"><span className="or-wordmark">PING <span>CHAT</span></span><span className="or-mono">{t("Campaign preview")}</span></div>
            <div className="or-preview-body">
              <div className="or-preview-heading"><span className="or-avatar" aria-hidden="true">L</span><div><strong>Loja Exemplo</strong><span>@loja.exemplo · Instagram</span></div><span className="or-active">{t("Active")}</span></div>
              <div className="or-post"><p>{t("Comment GUIDE below and I will send you the link.")}</p></div>
              <div className="or-comment"><span className="or-avatar or-avatar-small" aria-hidden="true">A</span><div><strong>ana.exemplo</strong><p>{t("GUIDE! I need this")}</p></div></div>
              <div className="or-match"><span aria-hidden="true">↓</span><span>{t("Keyword found")}</span><span className="or-match-line" /><span>{t("Private reply")}</span></div>
              <div className="or-message"><p>{t("Hi! Here is the link you asked for.")}</p><span className="or-message-link">{t("Open the guide")} <span aria-hidden="true">↗</span></span></div>
              <div className="or-delivered"><span aria-hidden="true">✓</span> {t("Sent through the official Instagram API")}</div>
            </div>
            <figcaption>{t("Illustrative example of a campaign. Names and messages are fictional.")}</figcaption>
          </figure>
        </section>

        <ul className="or-container or-principles" aria-label={t("Safe for your account")}>{proof.map(item => <li key={item}>{item}</li>)}</ul>

        <div className="or-container">
          <div className="or-sheet">
            <section className="or-section">
              <div className="or-section-intro">
                <h2>{t("Every unanswered comment is a sale that walked away.")}</h2>
                <p>{t("Your post took off and the comments piled up. Answering one by one takes hours, the link goes out late and half the people have already lost interest.")}</p>
              </div>
              <div className="or-compare">
                <div><h3>{t("Without PING CHAT")}</h3><ul>{compare.map(([before]) => <li key={before}>{before}</li>)}</ul></div>
                <div className="or-compare-after"><h3>{t("With PING CHAT")}</h3><ul>{compare.map(([, after]) => <li key={after}>{after}</li>)}</ul></div>
              </div>
            </section>

            <section id="how" className="or-section or-how">
              <div><h2>{t("Working in 3 steps")}</h2><p>{t("You do not need to know how to code or set up anything at Meta.")}</p></div>
              <ol className="or-steps">{steps.map(([title, text], index) => <li key={title}><span className="or-step-number">0{index + 1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
            </section>

            <section id="features" className="or-section">
              <div className="or-section-intro"><h2>{t("Everything you need to sell on Instagram")}</h2></div>
              <div className="or-feature-grid">{features.map(([title, text]) => <article key={title}><h3>{title}</h3><p>{text}</p></article>)}</div>
              <div className="or-section-cta">{cta}</div>
            </section>

            <section className="or-section or-how">
              <div><h2>{t("Safe for your account")}</h2><p>{t("PING CHAT only uses Meta's official integration. We never ask for your Instagram password, we do not scrape data and we do not automate a browser. Tokens are stored encrypted and you can disconnect at any time.")}</p></div>
              <div><h2>{t("Built by creators, used in our own campaigns")}</h2><p>{t("PING CHAT runs our own Instagram campaigns every day, on real posts with real comments. What you sign up for is the same tool we use.")}</p></div>
            </section>

            {selling && <section id="plans" className="or-section">
              <div className="or-section-intro"><h2>{t("Simple plans, in reais")}</h2><p>{t("Start with the free trial and choose a plan only if you like it.")}</p></div>
              <div className="or-plan-grid">{BILLING_PLAN_IDS.map(id => {
                const plan = BILLING_PLANS[id];
                const featured = id === "pro-v1";
                return <article key={id} className={featured ? "or-plan or-plan-featured" : "or-plan"}>
                  {featured && <span className="or-plan-badge">{t("Most chosen")}</span>}
                  <h3>{planNames[id]}</h3>
                  <p className="or-plan-price"><strong>{money(plan.amountCents)}</strong> <span>{t("per month")}</span></p>
                  <ul>
                    <li>{t("{count} Instagram account(s)", { count: plan.accounts })}</li>
                    <li>{t("{count} DMs per month", { count: number(plan.dms) })}</li>
                    <li>{t("{count} publications per month", { count: number(plan.publications) })}</li>
                    <li>{t("{count} team member(s)", { count: plan.members })}</li>
                  </ul>
                  <Link className={featured ? "or-button or-button-primary" : "or-button"} href={SIGNUP}>{t("Start free")}</Link>
                </article>;
              })}</div>
            </section>}

            <section className="or-section or-guarantee">
              <h2>{t("You risk nothing to try")}</h2>
              <p>{t("3 days free, with no card. After subscribing, you can cancel the renewal in two clicks and, by law, you have 7 days to change your mind about the first payment.")}</p>
            </section>

            <section id="faq" className="or-section or-faq">
              <div><h2>{t("Frequently asked questions")}</h2></div>
              <div>{faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
            </section>
          </div>
        </div>

        <section className="or-container or-closing">
          <h2>{t("Your next post can already sell on its own.")}</h2>
          <p>{t("Create your account now and set up your first campaign in minutes.")}</p>
          <div className="or-actions">{cta}<Link className="or-text-link" href="/pricing">{t("See plans and prices")}</Link></div>
          <p className="or-hero-note">{t("No card to start. Cancel whenever you want.")}</p>
        </section>
      </main>
      <footer className="or-footer">
        <div className="or-container">
          <p>{t("PING CHAT is operated by Pereira Negócios Digitais LTDA, CNPJ 40.526.791/0001-02.")} {t("Support")}: <a href="mailto:contato@pingchatbr.app">contato@pingchatbr.app</a></p>
          <nav aria-label={t("Terms")}><Link href="/pricing">{t("Pricing plans")}</Link>{" · "}<Link href="/docs/mcp">{t("AI integrations")}</Link>{" · "}<Link href="/privacy">{t("Privacy")}</Link>{" · "}<Link href="/terms">{t("Terms")}</Link>{" · "}<Link href="/data-deletion">{t("Data deletion")}</Link></nav>
          <p>{t("Based on OpenReply")} · <a href="https://github.com/diwenne/openreply">OpenReply</a> · <a href="https://diwenhuang.ca">Diwen Huang</a></p>
        </div>
      </footer>
    </div>
  </I18nProvider>;
}
