import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { fill } from "@/i18n";
import { getGroupContext } from "@/lib/group";
import { currencyLabel } from "@/lib/money";
import { closePot, savePot } from "../actions";

export const metadata = { title: "Pot" };

export default async function PotPage({ params }: { params: Promise<{ gid: string; pid: string }> }) {
  const { gid, pid } = await params;
  const { sb, group, lang, t } = await getGroupContext(gid);
  if (!/^[0-9a-f-]{36}$/i.test(pid)) notFound();
  const P = t.pots;
  const [{ data: pot }, { data: members }, { data: inPot }] = await Promise.all([
    sb.from("pots").select("id, name, contribution_per_hand, collectors_per_meeting, status").eq("id", pid).eq("group_id", gid).maybeSingle(),
    sb.from("members").select("id, name").eq("group_id", gid).eq("status", "active").order("name"),
    sb.from("pot_members").select("member_id, hands").eq("pot_id", pid),
  ]);
  if (!pot) notFound();
  const hands = new Map((inPot ?? []).map((x) => [x.member_id as string, x.hands as number]));

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/settings#pots`} title={pot.name as string} sub={group.name} />
      <main className="wrap stack">
        {pot.status === "closed" ? <p className="card">{P.closed}</p> : (
          <>
            <ActionForm action={savePot.bind(null, gid, pid)} errors={t.errors} submit={P.save} okText={t.groupForm.saved} className="card stack">
              <div className="field">
                <label htmlFor="name">{P.name}</label>
                <input id="name" name="name" className="input" required maxLength={40} defaultValue={pot.name as string} />
              </div>
              <div className="grid2">
                <div className="field">
                  <label htmlFor="amount">{fill(t.groupForm.contribution, { cur: currencyLabel(group.currency) })}</label>
                  <input id="amount" name="amount" className="input num" inputMode="numeric" required defaultValue={Number(pot.contribution_per_hand)} />
                </div>
                <div className="field">
                  <label htmlFor="collectors">{t.cycle.perMeeting}</label>
                  <select id="collectors" name="collectors" className="input" defaultValue={Number(pot.collectors_per_meeting)}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
              </div>
              <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend style={{ fontWeight: 600 }}>{P.members}</legend>
                <p className="small muted" style={{ margin: 0 }}>{P.membersHint}</p>
                <ul className="list">
                  {(members ?? []).map((m) => (
                    <li key={m.id as string} className="row">
                      <input type="hidden" name="member" value={m.id as string} />
                      <label className="check row-main" style={{ margin: 0 }}>
                        <input type="checkbox" name={`in_${m.id}`} defaultChecked={hands.has(m.id as string)} />
                        <span>{m.name as string}</span>
                      </label>
                      <label className="visually-hidden" htmlFor={`hands_${m.id}`}>{t.members.handsLabel}</label>
                      <select id={`hands_${m.id}`} name={`hands_${m.id}`} className="input" style={{ width: 112 }} defaultValue={hands.get(m.id as string) ?? 1}>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n === 1 ? t.members.hand : fill(t.members.hands, { n })}</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
              </fieldset>
            </ActionForm>
            <Link className="btn btn-ghost btn-block" href={`/app/g/${gid}/cycle?pot=${pid}`}>{P.turnOrder}</Link>
            <form action={closePot.bind(null, gid, pid)}>
              <ConfirmSubmit className="btn btn-ghost btn-block" label={P.close} question={P.closeConfirm} />
            </form>
          </>
        )}
      </main>
    </>
  );
}
