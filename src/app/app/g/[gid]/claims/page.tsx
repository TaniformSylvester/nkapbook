import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { AmountField, MemberSelect, OpId } from "@/components/Fields";
import { SubmitButton } from "@/components/SubmitButton";
import { fill } from "@/i18n";
import { checkClaim, payCode, payStatus, type Deposit, type PayStatus } from "@/lib/bank-match";
import { fmtDate } from "@/lib/dates";
import { getGroupContext } from "@/lib/group";
import { currencyLabel, formatMoney } from "@/lib/money";
import type { Method } from "@/lib/offline/types";
import { waLink } from "@/lib/whatsapp";
import { PushSection } from "../PushSection";
import { addDeposit, decideClaim, matchDeposit, removeDeposit } from "./actions";

export const metadata = { title: "Payments to confirm" };

type Claim = {
  id: string; member_id: string; amount: number; method: Method; reference: string; status: "pending" | "confirmed" | "rejected";
  claimed_at: string; decided_at: string | null; paid_on: string | null; branch: string | null; photo_path: string | null;
};
const COLS = "id, member_id, amount, method, reference, status, claimed_at, decided_at, paid_on, branch, photo_path";
const BOARD: PayStatus[] = ["clear", "waiting", "owing"];

export default async function ClaimsPage({ params, searchParams }: { params: Promise<{ gid: string }>; searchParams: Promise<{ r?: string }> }) {
  const { gid } = await params;
  const { sb, group, lang, t } = await getGroupContext(gid);
  const C = t.claims;
  const B = C.bank;
  const f = (n: number) => formatMoney(n, lang, group.currency);
  const day = (d: string) => fmtDate(lang, d, { day: "numeric", month: "short", year: "numeric" });
  const [{ data: waiting }, { data: checked }, { data: members }, { data: free }, { data: codes }, { data: bal }] = await Promise.all([
    sb.from("payment_claims").select(COLS).eq("group_id", gid).eq("status", "pending").order("claimed_at", { ascending: false }).returns<Claim[]>(),
    sb.from("payment_claims").select(COLS).eq("group_id", gid).neq("status", "pending").order("decided_at", { ascending: false }).limit(20).returns<Claim[]>(),
    sb.from("members").select("id, name, status").eq("group_id", gid).order("name"),
    sb.from("bank_deposit_list").select("id, amount, deposited_on, reference, depositor, entry_id").eq("group_id", gid).eq("free", true)
      .order("deposited_on", { ascending: false }).returns<(Deposit & { entry_id: string | null })[]>(),
    sb.from("member_pay_codes").select("member_id, n").eq("group_id", gid),
    sb.from("member_balances").select("member_id, contribution_owing").eq("group_id", gid).eq("status", "active"),
  ]);
  const pending = waiting ?? [];
  const deposits = free ?? [];
  const name = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));
  const active = (members ?? []).filter((m) => m.status === "active") as { id: string; name: string }[];
  const code = new Map((codes ?? []).map((c) => [c.member_id as string, c.n as number]));
  const withCode = (c: Claim) => ({ ...c, code: code.get(c.member_id) ?? null });
  const bankClaims = pending.filter((c) => c.method === "bank").map(withCode);
  const when = (d: string) => fmtDate(lang, d, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const paths = pending.flatMap((c) => (c.photo_path ? [c.photo_path] : []));
  const { data: signed } = paths.length ? await sb.storage.from("slips").createSignedUrls(paths, 3600) : { data: [] };
  const photo = new Map((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])));

  const owing = new Map((bal ?? []).map((b) => [b.member_id as string, Number(b.contribution_owing)]));
  const reported = new Set(pending.map((c) => c.member_id));
  const board = active.map((m) => ({ ...m, status: payStatus(owing.get(m.id) ?? 0, reported.has(m.id)) }));
  const shareText = [
    fill(C.board.msg, { group: group.name, date: day(new Date().toISOString()) }),
    ...BOARD.flatMap((s) => {
      const names = board.filter((m) => m.status === s).map((m) => `- ${m.name}`);
      return names.length ? [`\n*${C.board[s]}*`, ...names] : [];
    }),
    `\n${C.board.rule}`,
  ].join("\n");

  const r = (await searchParams).r;
  const result = r && r in C.results ? (r as keyof typeof C.results) : r ? "error" : null;

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}`} title={C.title} sub={group.name} />
      <main className="wrap stack">
        {result && <p className={result === "ok" ? "note" : "error"} role={result === "ok" ? "status" : "alert"} style={{ margin: 0 }}>{C.results[result]}</p>}
        <p className="small muted" style={{ margin: 0 }}>{C.lead}</p>
        {pending.length === 0 && <p className="card">{C.none}</p>}
        {pending.map((c) => {
          const bank = c.method === "bank";
          const check = bank ? checkClaim(withCode(c), deposits, bankClaims, [...code.values()]) : null;
          const url = c.photo_path ? photo.get(c.photo_path) : undefined;
          const n = code.get(c.member_id);
          return (
            <section key={c.id} className="card stack">
              <div>
                <div className="row-title">{name.get(c.member_id) ?? "?"}{bank && n ? <span className="muted"> · {payCode(n)}</span> : null}</div>
                <div style={{ fontSize: "1.4rem", fontWeight: 700 }}>{f(c.amount)}</div>
                <div className="small muted">{t.methods[c.method]} · <span className="code">{c.reference}</span> · {when(c.claimed_at)}</div>
                {(c.paid_on || c.branch) && (
                  <div className="small muted">{[c.paid_on && fill(C.slip.date, { date: day(c.paid_on) }), c.branch && fill(C.slip.branch, { branch: c.branch })].filter(Boolean).join(" · ")}</div>
                )}
              </div>
              {bank && (url ? (
                <a href={url} target="_blank" rel="noopener noreferrer" className="small">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={C.slip.photo} loading="lazy" style={{ display: "block", width: "100%", maxHeight: 220, objectFit: "contain", background: "var(--line)", borderRadius: "var(--radius-sm)" }} />
                  {C.slip.open}
                </a>
              ) : <p className="small muted" style={{ margin: 0 }}>{C.slip.noPhoto}</p>)}
              {check?.otherAmount && <p className="error small">{fill(B.otherAmount, { amount: f(check.otherAmount.amount), claimed: f(c.amount) })}</p>}
              {check?.oldDays && <p className="error small">{fill(B.old, { n: check.oldDays })}</p>}
              {!check ? (
                <p className="small" style={{ margin: 0 }}>{fill(C.check, { method: t.methods[c.method], ref: c.reference })}</p>
              ) : check.matches.length === 0 ? (
                <p className="small" style={{ margin: 0 }}>{B.waiting}</p>
              ) : check.matches.slice(0, 3).map(({ deposit: d, how }) => (
                <form key={d.id} action={matchDeposit.bind(null, gid, d.id, c.id)} className="stack">
                  <p className={how === "sure" ? "note small" : "small"}>
                    {how === "sure" ? "✓ " : ""}{fill(B[how], { amount: f(d.amount), date: day(d.deposited_on) })}
                    {(d.reference || d.depositor) && <><br /><span className="muted">{[d.reference, d.depositor].filter(Boolean).join(" · ")}</span></>}
                  </p>
                  {how === "sure" ? <SubmitButton>{B.match}</SubmitButton> : (
                    <ConfirmSubmit className="btn btn-ghost btn-block" label={B.match} question={fill(B.maybeConfirm, { name: name.get(c.member_id) ?? "?" })} />
                  )}
                </form>
              ))}
              <div className={bank ? undefined : "grid2"}>
                {!bank && (
                  <form action={decideClaim.bind(null, gid, c.id, true)}>
                    <ConfirmSubmit className="btn btn-block" label={C.confirm} question={C.momoConfirm} />
                  </form>
                )}
                <form action={decideClaim.bind(null, gid, c.id, false)}>
                  <ConfirmSubmit className="btn btn-ghost btn-block" label={C.reject} question={C.rejectConfirm} />
                </form>
              </div>
            </section>
          );
        })}

        <section className="card stack" id="bank">
          <h2 style={{ margin: 0 }}>{B.title}</h2>
          <p className="small muted" style={{ margin: 0 }}>{B.lead}</p>
          <h3>{B.add}</h3>
          <ActionForm action={addDeposit.bind(null, gid)} errors={t.errors} submit={B.save} okText={B.saved}>
            <OpId />
            <div className="grid2">
              <div className="field">
                <label htmlFor="dep-date">{B.date}</label>
                <input id="dep-date" name="deposited_on" type="date" className="input" required />
              </div>
              <AmountField id="dep-amount" label={fill(t.money.amount, { cur: currencyLabel(group.currency) })} />
            </div>
            <div className="field">
              <label htmlFor="dep-ref">{B.reference}</label>
              <input id="dep-ref" name="reference" className="input" maxLength={64} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="dep-name">{B.depositor}</label>
              <input id="dep-name" name="depositor" className="input" maxLength={120} autoComplete="off" />
            </div>
          </ActionForm>
        </section>

        {deposits.length > 0 && (
          <section className="stack">
            <h2>{B.free}</h2>
            <p className="small muted" style={{ margin: 0 }}>{B.freeLead}</p>
            {deposits.map((d) => (
              <div key={d.id} className="card stack">
                <div>
                  <div className="row-title">{f(d.amount)} · {day(d.deposited_on)}</div>
                  {(d.reference || d.depositor) && <div className="small muted">{[d.reference, d.depositor].filter(Boolean).join(" · ")}</div>}
                </div>
                <form action={matchDeposit.bind(null, gid, d.id, null)} className="stack">
                  <MemberSelect members={active} label={B.whose} id={`who-${d.id}`} />
                  <SubmitButton className="btn btn-ghost btn-block">{B.record}</SubmitButton>
                </form>
                {!d.entry_id && (
                  <form action={removeDeposit.bind(null, gid, d.id)}>
                    <ConfirmSubmit label={B.remove} question={B.removeConfirm} />
                  </form>
                )}
              </div>
            ))}
          </section>
        )}

        {board.length > 0 && (
          <section className="stack" id="board">
            <h2>{C.board.title}</h2>
            <ul className="list">
              {board.map((m) => (
                <li key={m.id} className="row">
                  <span className="row-main">
                    <span className="row-title">{m.name}</span>
                    {code.has(m.id) && <span className="row-sub">{payCode(code.get(m.id)!)}</span>}
                  </span>
                  <span className={`chip${m.status === "owing" ? " chip-danger" : m.status === "waiting" ? " chip-muted" : ""}`}>{C.board[m.status]}</span>
                </li>
              ))}
            </ul>
            <p className="small muted">{C.board.rule}</p>
            <a className="btn btn-ghost btn-block" target="_blank" rel="noopener" href={waLink(null, shareText)}>{C.board.share}</a>
          </section>
        )}

        <PushSection gid={gid} lang={lang} t={t} />
        {(checked ?? []).length > 0 && (
          <section className="stack">
            <h2>{C.recent}</h2>
            <ul className="list">
              {(checked ?? []).map((c) => (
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
