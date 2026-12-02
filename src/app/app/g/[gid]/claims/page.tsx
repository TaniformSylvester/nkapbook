import { AppHeader } from "@/components/AppHeader";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { fill } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { getGroupContext } from "@/lib/group";
import { formatMoney } from "@/lib/money";
import type { Method } from "@/lib/offline/types";
import { PushSection } from "../PushSection";
import { decideClaim } from "./actions";

export const metadata = { title: "Payments to confirm" };

type Claim = { id: string; member_id: string; amount: number; method: Method; reference: string; status: "pending" | "confirmed" | "rejected"; claimed_at: string; decided_at: string | null };

export default async function ClaimsPage({ params }: { params: Promise<{ gid: string }> }) {
  const { gid } = await params;
  const { sb, group, lang, t } = await getGroupContext(gid);
  const C = t.claims;
  const f = (n: number) => formatMoney(n, lang, group.currency);
  const [{ data: claims }, { data: members }] = await Promise.all([
    sb.from("payment_claims").select("id, member_id, amount, method, reference, status, claimed_at, decided_at").eq("group_id", gid)
      .order("claimed_at", { ascending: false }).limit(60).returns<Claim[]>(),
    sb.from("members").select("id, name").eq("group_id", gid),
  ]);
  const name = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));
  const pending = (claims ?? []).filter((c) => c.status === "pending");
  const decided = (claims ?? []).filter((c) => c.status !== "pending").slice(0, 20);
  const when = (d: string) => fmtDate(lang, d, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}`} title={C.title} sub={group.name} />
      <main className="wrap stack">
        <p className="small muted" style={{ margin: 0 }}>{C.lead}</p>
        {pending.length === 0 ? (
          <p className="card">{C.none}</p>
        ) : (
          pending.map((c) => (
            <section key={c.id} className="card stack">
              <div>
                <div className="row-title">{name.get(c.member_id) ?? "?"}</div>
                <div style={{ fontSize: "1.4rem", fontWeight: 700 }}>{f(c.amount)}</div>
                <div className="small muted">{t.methods[c.method]} · <span className="code">{c.reference}</span> · {when(c.claimed_at)}</div>
              </div>
              <p className="small" style={{ margin: 0 }}>{fill(C.check, { method: t.methods[c.method], ref: c.reference })}</p>
              <div className="grid2">
                <form action={decideClaim.bind(null, gid, c.id, true)}>
                  <button className="btn btn-block">{C.confirm}</button>
                </form>
                <form action={decideClaim.bind(null, gid, c.id, false)}>
                  <ConfirmSubmit className="btn btn-ghost btn-block" label={C.reject} question={C.rejectConfirm} />
                </form>
              </div>
            </section>
          ))
        )}
        <PushSection gid={gid} lang={lang} t={t} />
        {decided.length > 0 && (
          <section className="stack">
            <h2>{C.recent}</h2>
            <ul className="list">
              {decided.map((c) => (
                <li key={c.id} className="row">
                  <span className="row-main">
                    <span className="row-title">{name.get(c.member_id) ?? "?"} · {f(c.amount)}</span>
                    <span className="row-sub">{t.methods[c.method]} · {c.reference} · {when(c.decided_at ?? c.claimed_at)}</span>
                  </span>
                  <span className={`chip${c.status === "rejected" ? " chip-danger" : ""}`}>{C.status[c.status]}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
