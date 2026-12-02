import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { fill, type Dict, type Lang } from "@/i18n";
import { currencyLabel, formatMoney } from "@/lib/money";
import { createPot } from "./pots/actions";

/** Settings → Pots: the main pot (the group's own settings) and any extra pots. */
export async function PotsSection({ sb, gid, currency, lang, t }: { sb: SupabaseClient; gid: string; currency: string; lang: Lang; t: Dict }) {
  const P = t.pots;
  const { data: pots } = await sb.from("pots").select("id, name, contribution_per_hand, status, pot_members(count)").eq("group_id", gid).eq("status", "active").order("created_at");
  return (
    <section className="card stack" id="pots">
      <h2 style={{ margin: 0 }}>{P.title}</h2>
      <p className="small muted" style={{ margin: 0 }}>{P.lead}</p>
      {(pots ?? []).length > 0 && (
        <ul className="list">
          {(pots ?? []).map((p) => {
            const n = (p.pot_members as unknown as { count: number }[])[0]?.count ?? 0;
            return (
              <li key={p.id as string}>
                <Link className="row" href={`/app/g/${gid}/pots/${p.id}`}>
                  <span className="row-main">
                    <span className="row-title">{p.name as string}</span>
                    <span className="row-sub">{fill(P.row, { amount: formatMoney(Number(p.contribution_per_hand), lang, currency), n })}</span>
                  </span>
                  <span aria-hidden="true">›</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <details>
        <summary className="btn-link">{P.add}</summary>
        <ActionForm action={createPot.bind(null, gid)} errors={t.errors} submit={P.create} className="stack">
          <div className="field">
            <label htmlFor="pot-name">{P.name}</label>
            <input id="pot-name" name="name" className="input" required maxLength={40} placeholder={P.nameHint} />
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="pot-amount">{fill(t.groupForm.contribution, { cur: currencyLabel(currency) })}</label>
              <input id="pot-amount" name="amount" className="input num" inputMode="numeric" required />
            </div>
            <div className="field">
              <label htmlFor="pot-collectors">{t.cycle.perMeeting}</label>
              <select id="pot-collectors" name="collectors" className="input" defaultValue={1}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
        </ActionForm>
      </details>
    </section>
  );
}
