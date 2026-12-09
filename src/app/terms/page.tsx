import { Footer } from "@/components/Footer";
import { TopBar } from "@/components/TopBar";
import { termsOfService, UPDATED } from "@/content/terms";
import { getT } from "@/i18n/server";
import { fmtDate } from "@/lib/dates";

export async function generateMetadata() {
  const { lang } = await getT();
  return { title: termsOfService(lang).title };
}

export default async function TermsPage() {
  const { lang, t } = await getT();
  const P = termsOfService(lang);
  return (
    <>
      <TopBar lang={lang} t={t} />
      <main className="wrap prose">
        <h1>{P.title}</h1>
        <p className="small muted">{P.updated} {fmtDate(lang, UPDATED)}</p>
        {lang === "pcm" && <p className="note small">{t.footer.englishOnly}</p>}
        {P.intro.map((x) => <p key={x}>{x}</p>)}
        {P.sections.map((s) => (
          <section key={s.h} id={s.id}>
            <h2>{s.h}</h2>
            {s.ul && <ul>{s.ul.map((x) => <li key={x}>{x}</li>)}</ul>}
            {s.p?.map((x) => <p key={x}>{x}</p>)}
          </section>
        ))}
      </main>
      <Footer t={t} />
    </>
  );
}
