import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { fill } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { getGroupContext } from "@/lib/group";
import { currencyLabel } from "@/lib/money";
import { recordOpening } from "./actions";

export const metadata = { title: "Opening balances" };

export default async function OpeningPage({ params }: { params: Promise<{ gid: string }> }) {
  const { gid } = await params;
  const { sb, group, lang, t } = await getGroupContext(gid);
  const O = t.opening;
  const cur = currencyLabel(group.currency);
  const [{ data: members }, { count: meetings }] = await Promise.all([
    sb.from("members").select("id, name").eq("group_id", gid).eq("status", "active").order("name"),
    sb.from("meetings").select("id", { count: "exact", head: true }).eq("group_id", gid),
  ]);
  const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const field = (id: string, name: string, label: string) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} className="input num" inputMode="numeric" pattern="[0-9 ,.]*" placeholder="0" />
    </div>
  );

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}`} title={O.title} sub={group.name} />
      <main className="wrap stack">
        {group.opening_at ? (
          <p className="card">{fill(O.done, { date: fmtDate(lang, group.opening_at) })}</p>
        ) : (meetings ?? 0) > 0 ? (
          <p className="card">{O.tooLate}</p>
        ) : (
          <>
            <p className="muted" style={{ margin: 0 }}>{O.lead}</p>
            <p className="note small" style={{ margin: 0 }}>
              {O.turnsFirst} <Link href={`/app/g/${gid}/cycle`}>{t.cycle.title} →</Link>
            </p>
            <ActionForm action={recordOpening.bind(null, gid)} errors={t.errors} submit={O.save} okText={O.saved} className="stack">
              {(members ?? []).map((m) => (
                <fieldset key={m.id as string} className="card stack opening-member">
                  <legend><strong>{m.name as string}</strong></legend>
                  <input type="hidden" name="member" value={m.id as string} />
                  <div className="grid2">
                    {field(`owing_${m.id}`, `owing_${m.id}`, fill(O.owing, { cur }))}
                    {field(`fines_${m.id}`, `fines_${m.id}`, fill(O.fines, { cur }))}
                    {field(`savings_${m.id}`, `savings_${m.id}`, fill(O.savings, { cur }))}
                    {field(`loan_${m.id}`, `loan_${m.id}`, fill(O.loan, { cur }))}
                  </div>
                  <div className="field">
                    <label htmlFor={`due_${m.id}`}>{O.loanDue}</label>
                    <input id={`due_${m.id}`} name={`due_${m.id}`} type="date" className="input" defaultValue={inDays(90)} />
                  </div>
                </fieldset>
              ))}
              <section className="card stack">
                <div className="field">
                  <label htmlFor="fund_cash">{fill(O.cash, { cur })}</label>
                  <span className="hint" id="fund-cash-hint">{O.cashHint}</span>
                  <input id="fund_cash" name="fund_cash" className="input num" inputMode="numeric" pattern="[0-9 ,.]*" aria-describedby="fund-cash-hint" />
                </div>
              </section>
              <p className="small muted" style={{ margin: 0 }}>{O.once}</p>
              <label className="check">
                <input type="checkbox" name="checked" required />
                <span>{O.confirm}</span>
              </label>
            </ActionForm>
          </>
        )}
      </main>
    </>
  );
}
