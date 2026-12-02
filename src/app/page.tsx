import { cookies } from "next/headers";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { TopBar } from "@/components/TopBar";
import { getT } from "@/i18n/server";
import { REF_COOKIE } from "@/lib/referral";
import { SITE, SUPPORT_EMAIL } from "@/lib/site";

export const metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  const { lang, t } = await getT();
  const L = t.landing;
  const invited = !!(await cookies()).get(REF_COOKIE);
  // Structured data so search engines understand what NkapBook is (and can show the questions as rich results).
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "NkapBook",
      url: SITE,
      applicationCategory: "FinanceApplication",
      operatingSystem: "Android, iOS, Web",
      description: L.seoDescription,
      inLanguage: ["en", "fr"],
      image: `${SITE}/og.png`,
      offers: { "@type": "Offer", price: "2000", priceCurrency: "XAF", description: L.price },
    },
    { "@context": "https://schema.org", "@type": "Organization", name: "NkapBook", url: SITE, logo: `${SITE}/brand/nkapbook-symbol.png`, email: SUPPORT_EMAIL },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: L.faq.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
    },
  ];

  return (
    <>
      <TopBar lang={lang} t={t} />
      <main className="wrap stack">
        <h1>{t.home.headline}</h1>
        <p className="muted">{t.home.lead}</p>
        {invited && <p className="note" role="status">{t.invite.invited}</p>}
        <p className="note">{t.home.neverHold}</p>
        <Link href="/login" className="btn btn-block">{t.home.cta}</Link>
        <p className="small muted">{t.home.forMembers}</p>

        <section className="stack landing" aria-labelledby="features">
          <h2 id="features">{L.featuresTitle}</h2>
          <ul className="features">
            {L.features.map((f) => (
              <li key={f.title} className="card">
                <h3>{f.title}</h3>
                <p className="small muted">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="stack landing" aria-labelledby="steps">
          <h2 id="steps">{L.stepsTitle}</h2>
          <ol className="steps">{L.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </section>

        <section className="card stack landing" aria-labelledby="price">
          <h2 id="price">{L.priceTitle}</h2>
          <p style={{ margin: 0 }}>{L.price}</p>
          <p className="small muted" style={{ margin: 0 }}>{L.abroad}</p>
          <Link href="/login" className="btn btn-block">{t.home.cta}</Link>
        </section>

        <section className="stack landing" aria-labelledby="faq">
          <h2 id="faq">{L.faqTitle}</h2>
          {L.faq.map((x) => (
            <details key={x.q} className="faq">
              <summary>{x.q}</summary>
              <p className="small">{x.a}</p>
            </details>
          ))}
        </section>
      </main>
      <Footer t={t} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
