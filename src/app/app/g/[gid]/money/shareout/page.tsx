import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { CopyButton } from "@/components/CopyButton";
import { MethodSelect } from "@/components/Fields";
import { PrintButton } from "@/components/PrintButton";
import { fill } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { getGroupContext } from "@/lib/group";
import { formatMoney } from "@/lib/money";
import { SHARE_METHODS, shareoutText, type ShareMethod } from "@/lib/shareout";
import { loadShareout } from "@/lib/shareout-data";
import { waLink } from "@/lib/whatsapp";
import { recordShareout } from "../actions";

export const metadata = { title: "Savings share-out" };

export default async function ShareoutPage({ params, searchParams }: { params: Promise<{ gid: string }>; searchParams: Promise<{ m?: string }> }) {
  const { gid } = await params;
  const sp = await searchParams;
  const { sb, group, lang, t } = await getGroupContext(gid);
  const asked: ShareMethod = SHARE_METHODS.includes(sp.m as ShareMethod) ? (sp.m as ShareMethod) : "savings";
  const s = await loadShareout(sb, gid, asked);
  const S = t.shareout;
  const f = (n: number) => formatMoney(n, lang, group.currency);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Douala" });
  const text = shareoutText(S.msg, fill, { group: group.name, date: fmtDate(lang, today), money: f, s });
  const canRecord = s.rows.length > 0 && s.unpaid.length === 0;

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/money`} title={S.title} sub={group.name} />
      <main className="wrap stack print-doc">
        <p className="small muted no-print" style={{ margin: 0 }}>{S.lead}</p>
        {s.last && <p className="note small" style={{ margin: 0 }}>{fill(S.last, { date: fmtDate(lang, s.last.done_at), amount: f(s.last.total), n: s.last.members })}</p>}

        <div className="field no-print">
          <span className="label" id="method-label">{S.method}</span>
          <div className="segmented" role="group" aria-labelledby="method-label">
            {SHARE_METHODS.map((m) => (
              <Link key={m} href={`/app/g/${gid}/money/shareout?m=${m}`} aria-current={m === s.method ? "true" : undefined} replace scroll={false}>{S.methods[m]}</Link>
            ))}
          </div>
          {asked === "equal" && s.method !== "equal" && <p className="small muted" style={{ margin: "4px 0 0" }}>{S.lossNote}</p>}
        </div>

        <div className="grid2">
          <div className="stat">
            <div className="label">{S.value}</div>
            <div className="value">{f(s.value)}</div>
          </div>
          <div className="stat">
            <div className="label">{S.profit}</div>
            <div className="value">{f(s.profit)}</div>
          </div>
        </div>
        <p className="small muted" style={{ margin: 0 }}>{fill(S.valueSub, { cash: f(s.cash), loans: f(s.loansOut) })}</p>

        {s.rows.length === 0 ? (
          <p className="card">{S.noSavers}</p>
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label={S.title}>
            <table className="print-table">
              <thead><tr><th>{S.member}</th><th className="r">{S.saved}</th><th className="r">{S.profit}</th><th className="r">{S.loanTaken}</th><th className="r">{S.handOver}</th></tr></thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.member_id}>
                    <td>{r.name}</td>
                    <td className="r">{f(r.savings)}</td>
                    <td className="r">{f(r.profit)}</td>
                    <td className="r">{r.loanTaken > 0 ? `−${f(r.loanTaken)}` : "—"}</td>
                    <td className="r"><strong>{f(r.handOver)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th>{S.total}</th><th className="r">{f(s.savings)}</th><th className="r">{f(s.profit)}</th><th className="r">{f(s.rows.reduce((a, r) => a + r.loanTaken, 0))}</th><th className="r">{f(s.handOver)}</th></tr></tfoot>
            </table>
          </div>
        )}

        {s.unpaid.length > 0 && (
          <div className="error" role="alert">
            <p style={{ margin: 0 }}>{S.collectFirst}</p>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{s.unpaid.map((u) => <li key={u.name}>{fill(S.collectLine, { name: u.name, amount: f(u.amount) })}</li>)}</ul>
          </div>
        )}

        {s.rows.length > 0 && (
          <div className="stack no-print">
            <a className="btn btn-ghost btn-block" href={waLink(null, text)} target="_blank" rel="noopener">{S.share}</a>
            <CopyButton text={text} label={t.link.copy} done={t.link.copied} />
            <PrintButton label={t.exports.print} />
          </div>
        )}

        {canRecord && (
          <section className="card stack no-print">
            <h2 style={{ margin: 0 }}>{S.record}</h2>
            <p className="small muted" style={{ margin: 0 }}>{S.recordHint}</p>
            <ActionForm action={recordShareout.bind(null, gid, randomUUID())} errors={t.errors} submit={S.record} okText={S.recorded}>
              <input type="hidden" name="share_method" value={s.method} />
              <MethodSelect t={t} />
              <label className="check">
                <input type="checkbox" name="handed_over" required />
                <span>{S.recordConfirm}</span>
              </label>
            </ActionForm>
          </section>
        )}
      </main>
    </>
  );
}
