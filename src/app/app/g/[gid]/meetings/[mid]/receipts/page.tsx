import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { fill, isLang, LANGS } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { getGroupContext } from "@/lib/group";
import { loadReceiptRows } from "@/lib/receipts-data";

export const metadata = { title: "Receipts" };

export default async function ReceiptsPage({ params, searchParams }: {
  params: Promise<{ gid: string; mid: string }>; searchParams: Promise<{ l?: string; link?: string }>;
}) {
  const { gid, mid } = await params;
  const sp = await searchParams;
  const { sb, group, lang, t } = await getGroupContext(gid);
  if (!/^[0-9a-f-]{36}$/i.test(mid)) notFound();
  const msgLang = isLang(sp.l) ? sp.l : group.language;
  const withLink = sp.link === "1";
  const data = await loadReceiptRows(sb, group, mid, msgLang, withLink);
  if (!data) notFound();
  const R = t.receipts;
  const sent = data.rows.filter((r) => r.sent_at).length;
  const withPhone = data.rows.filter((r) => r.phone).length;
  const q = (member: string) => `?m=${member}&l=${msgLang}${withLink ? "&link=1" : ""}`;

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/meetings/${mid}`} title={R.title}
        sub={`${group.name} · ${fmtDate(lang, data.date, { weekday: "long", day: "numeric", month: "long" })}`} />
      <main className="wrap stack">
        <p className="small muted" style={{ margin: 0 }}>{R.lead}</p>
        {/* plain GET form: works without JavaScript */}
        <form className="card stack" method="get">
          <div className="field">
            <label htmlFor="l">{R.language}</label>
            <select id="l" name="l" className="input" defaultValue={msgLang}>
              {LANGS.map((x) => <option key={x} value={x}>{t.lang[x]}</option>)}
            </select>
          </div>
          <label className="check"><input type="checkbox" name="link" value="1" defaultChecked={withLink} /><span>{R.includeLink}</span></label>
          <button className="btn btn-ghost btn-block">OK</button>
        </form>
        {data.rows.length === 0 ? (
          <p className="card">{R.none}</p>
        ) : (
          <>
            <p className="note"><strong>{fill(R.progress, { sent, total: withPhone })}</strong></p>
            <ul className="list">
              {data.rows.map((r) => (
                <li key={r.member_id} className="mm-row">
                  <div className="mm-line">
                    <span className="mm-name" style={{ cursor: "default" }}>
                      <span className="row-title">{r.name}</span>
                      <span className="row-sub">{r.sent_at ? `✓ ${fill(R.sent, { time: fmtDate(lang, r.sent_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}` : r.phone ? "" : R.noPhone}</span>
                    </span>
                    {r.phone && (
                      <a className={`btn mm-pay${r.sent_at ? " btn-ghost" : ""}`} href={`/app/g/${gid}/meetings/${mid}/receipts/send${q(r.member_id)}`} target="_blank" rel="noopener">
                        {R.send}
                      </a>
                    )}
                  </div>
                  <details className="mm-panel">
                    <summary className="btn-link">{R.preview}</summary>
                    <p className="small" style={{ whiteSpace: "pre-wrap", background: "var(--paper)", padding: 8, borderRadius: 8 }}>{r.text}</p>
                  </details>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}
