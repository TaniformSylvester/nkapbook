import type { Metadata } from "next";
import { headers } from "next/headers";
import { Footer } from "@/components/Footer";
import { LangSwitch } from "@/components/LangSwitch";
import { Logo } from "@/components/Logo";
import { fill, type Lang } from "@/i18n";
import { getT } from "@/i18n/server";
import { clientIp } from "@/lib/client-ip";
import { fmtDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { isPreviewBot } from "@/lib/bots";
import type { Method } from "@/lib/offline/types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { inviteLink } from "@/lib/referral";
import { waLink } from "@/lib/whatsapp";
import { claimPayment, confirmPayout } from "./actions";
import { SmsFill } from "./SmsFill";

// Private page: never indexed, never cached by shared caches (see next.config.ts headers).
export const metadata: Metadata = {
  title: { absolute: "My NkapBook" },
  description: "Your private njangi record. Keep this link to yourself.",
  robots: { index: false, follow: false },
  openGraph: { title: "My NkapBook", description: "Your private njangi record. Keep this link to yourself." },
};
export const dynamic = "force-dynamic";

type Kind = "contribution_due" | "contribution_paid" | "payout" | "fine_charged" | "fine_paid" | "loan_disbursed" | "loan_interest"
  | "loan_repaid" | "event_due" | "event_paid" | "event_payout" | "fund_deposit" | "fund_withdrawal";
type MemberRecord = { group_id: string; meetings: number; on_time: number; streak: number; since: string | null };
type View =
  | { status: "not_found" | "revoked" | "rate_limited" | "unavailable" }
  | {
      status: "ok";
      member: { name: string; hands: number; status: string };
      group: { name: string; town: string | null; language: Lang; currency?: string };
      totals: { paid: number; contribution_owing: number; credit: number; fines_owing: number; loans_owing: number; events_owing: number; received: number };
      next: { date: string; collector: string } | null;
      turns: { position: number; hand_no: number; planned_date: string | null; meeting_date: string | null; collected_before?: boolean; pot?: string | null; bidding?: boolean }[];
      payouts: { id: string; amount: number; method: Method; date: string; confirmed_at: string | null; confirmed_via?: string | null }[];
      history: { id: string; kind: Kind; amount: number; method: Method | null; date: string; correction: boolean; reason: string | null; corrected: boolean }[];
      claims?: { id: string; amount: number; method: Method; reference: string; status: "pending" | "confirmed" | "rejected"; claimed_at: string }[];
    };

// Money in (+) or owed/received (no sign) from the member's point of view.
const PAID_KINDS: Kind[] = ["contribution_paid", "fine_paid", "loan_repaid", "event_paid", "fund_deposit"];

const CLAIM_RESULTS = ["ok", "duplicate", "invalid", "too_many", "rate_limited", "error"] as const;
type ClaimResult = (typeof CLAIM_RESULTS)[number];

export default async function MemberPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams?: Promise<{ claim?: string }> }) {
  const { token } = await params;
  const claimed = (await searchParams)?.claim;
  const claimResult = CLAIM_RESULTS.includes(claimed as ClaimResult) ? (claimed as ClaimResult) : null;
  let v: View = { status: "not_found" };
  // Link-preview robots (WhatsApp, Facebook, Telegram...) get a plain page: no member data, and the
  // visit doesn't count as the member opening their link.
  const preview = isPreviewBot((await headers()).get("user-agent"));
  if (preview) {
    const { lang, t } = await getT();
    return (
      <>
        <header className="topbar"><Logo /><LangSwitch current={lang} t={t} /></header>
        <main className="wrap"><p className="card">{t.me.privateNote}</p></main>
      </>
    );
  }
  if (/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
    try {
      const { data, error } = await supabaseAdmin().rpc("member_view", { p_token: token, p_ip: await clientIp() });
      if (error) throw error;
      if (data) v = data as View;
    } catch (e) {
      console.error("member_view failed", e);
      v = { status: "unavailable" };
    }
  }
  // The payment record is extra: the page still works without it.
  let rec: MemberRecord | null = null;
  if (v.status === "ok") {
    try {
      const { data, error } = await supabaseAdmin().rpc("member_record", { p_token: token });
      if (error) throw error;
      rec = (data as MemberRecord | null) ?? null;
    } catch (e) {
      console.error("member_record failed", e);
    }
  }
  const { lang, t } = await getT(v.status === "ok" ? v.group.language : undefined);
  const me = t.me;
  const fcfa = (n: number) => formatMoney(n, lang, v.status === "ok" ? v.group.currency : undefined);
  const day = (d: string) => fmtDate(lang, d);

  const header = (
    <header className="topbar">
      <Logo />
      <LangSwitch current={lang} t={t} />
    </header>
  );

  if (v.status !== "ok") {
    const msg = v.status === "revoked" ? me.revoked : v.status === "rate_limited" ? me.rateLimited
      : v.status === "unavailable" ? t.errors.generic : me.notFound;
    return (
      <>
        {header}
        <main className="wrap"><p className="card">{msg}</p></main>
      </>
    );
  }

  const owing = v.totals.contribution_owing + v.totals.fines_owing + v.totals.events_owing;
  const upcoming = v.turns.filter((x) => !x.meeting_date && !x.collected_before);
  const done = v.turns.filter((x) => x.meeting_date || x.collected_before);
  const toConfirm = v.payouts.filter((p) => !p.confirmed_at);

  return (
    <>
      {header}
      <main className="wrap stack me">
        <div>
          <p className="muted small" style={{ margin: 0 }}>{v.group.name}{v.group.town ? ` · ${v.group.town}` : ""}</p>
          <h1 style={{ marginBottom: 0 }}>{fill(me.hello, { name: v.member.name.split(" ")[0] ?? v.member.name })}</h1>
          {v.member.hands > 1 && <p className="small muted">{fill(me.hands, { n: v.member.hands })}</p>}
        </div>

        {toConfirm.map((p) => (
          <section key={p.id} className="mm-collector stack">
            <h2 style={{ margin: 0 }}>{me.payoutTitle}</h2>
            <p>{fill(me.payoutText, { amount: fcfa(p.amount), date: day(p.date), method: t.methods[p.method] })}</p>
            <form action={confirmPayout.bind(null, token, p.id)}>
              <button className="btn btn-block">{fill(me.confirmBtn, { amount: fcfa(p.amount) })}</button>
            </form>
          </section>
        ))}

        <div className="grid2">
          <div className="stat">
            <div className="label">{me.paid}</div>
            <div className="value">{fcfa(v.totals.paid)}</div>
          </div>
          <div className={`stat${owing > 0 ? " stat-owe" : ""}`}>
            <div className="label">{me.owing}</div>
            <div className="value">{fcfa(owing)}</div>
          </div>
        </div>
        {owing === 0 && <p className="note">{me.allClear}{v.totals.credit > 0 && <> {fill(me.credit, { amount: fcfa(v.totals.credit) })}</>}</p>}
        {(v.totals.fines_owing > 0 || v.totals.loans_owing > 0 || v.totals.events_owing > 0) && (
          <ul className="list">
            {v.totals.fines_owing > 0 && <li className="row"><span className="row-main">{me.fines}</span><span className="num">{fcfa(v.totals.fines_owing)}</span></li>}
            {v.totals.events_owing > 0 && <li className="row"><span className="row-main">{me.events}</span><span className="num">{fcfa(v.totals.events_owing)}</span></li>}
            {v.totals.loans_owing > 0 && <li className="row"><span className="row-main">{me.loans}</span><span className="num">{fcfa(v.totals.loans_owing)}</span></li>}
          </ul>
        )}

        {rec && rec.meetings > 0 && (
          <section className="card stack" id="record">
            <h2 style={{ margin: 0 }}>{me.record.title}</h2>
            <p style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700 }}>{fill(me.record.onTime, { ok: rec.on_time, n: rec.meetings })}</p>
            {rec.streak >= 2 && <p className="small" style={{ margin: 0 }}>{fill(me.record.streak, { n: rec.streak })}</p>}
            <p className="small muted" style={{ margin: 0 }}>{rec.since ? `${fill(me.record.since, { date: day(rec.since) })} · ` : ""}{me.record.lead}</p>
            <a className="btn btn-ghost btn-block" target="_blank" rel="noopener" href={waLink(null, fill(me.record.shareText, {
              group: v.group.name, ok: rec.on_time, n: rec.meetings, date: rec.since ? day(rec.since) : "",
            }))}>{me.record.share}</a>
          </section>
        )}

        <section className="card stack" id="paid">
          <h2 style={{ margin: 0 }}>{me.claim.title}</h2>
          <p className="small muted" style={{ margin: 0 }}>{me.claim.lead}</p>
          {claimResult && (
            <p className={claimResult === "ok" ? "note small" : "error small"} role={claimResult === "ok" ? "status" : "alert"} style={{ margin: 0 }}>
              {me.claim.results[claimResult]}
            </p>
          )}
          <SmsFill s={me.claim.sms} />
          <form action={claimPayment.bind(null, token)} className="stack">
            <div className="grid2">
              <div className="field">
                <label htmlFor="claim-amount">{me.claim.amount}</label>
                <input id="claim-amount" name="amount" className="input num" inputMode="numeric" pattern="[0-9 ,.]*" required defaultValue={v.totals.contribution_owing > 0 ? v.totals.contribution_owing : undefined} />
              </div>
              <div className="field">
                <label htmlFor="claim-method">{me.claim.method}</label>
                <select id="claim-method" name="method" className="input" defaultValue="mtn_momo">
                  {(["mtn_momo", "orange_money", "bank"] as const).map((m) => <option key={m} value={m}>{t.methods[m]}</option>)}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="claim-ref">{me.claim.reference}</label>
              <span className="hint" id="claim-ref-hint">{me.claim.referenceHint}</span>
              <input id="claim-ref" name="reference" className="input" required minLength={4} maxLength={64} autoComplete="off" aria-describedby="claim-ref-hint" />
            </div>
            <button className="btn btn-block">{me.claim.send}</button>
          </form>
          {(v.claims ?? []).length > 0 && (
            <ul className="list">
              {(v.claims ?? []).map((c) => (
                <li key={c.id} className="row">
                  <span className="row-main">
                    <span className="row-title">{fcfa(c.amount)} · {t.methods[c.method]}</span>
                    <span className="row-sub">{day(c.claimed_at.slice(0, 10))} · {c.reference}</span>
                  </span>
                  <span className={`chip${c.status === "rejected" ? " chip-danger" : c.status === "pending" ? " chip-muted" : ""}`}>{me.claim.status[c.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="stack">
          <h2>{me.yourTurn}</h2>
          {upcoming.length === 0 && done.length === 0 && <p className="muted">{me.noTurn}</p>}
          {upcoming[0] && (
            <p className="turn-big">
              <span className="turn">{upcoming[0].planned_date ? fill(me.turnOn, { date: day(upcoming[0].planned_date) }) : me.turnBidding}{upcoming[0].pot ? ` · ${upcoming[0].pot}` : ""}</span>
            </p>
          )}
          {upcoming.length > 1 && (
            <ul className="small" style={{ margin: 0 }}>
              {upcoming.map((x) => <li key={`${x.pot ?? ""}${x.position}`}>{x.planned_date ? fill(me.turnHand, { n: x.hand_no, date: day(x.planned_date) }) : me.turnBidding}{x.pot ? ` · ${x.pot}` : ""}</li>)}
            </ul>
          )}
          {done.map((x) => <p key={`${x.pot ?? ""}${x.position}`} className="small">✓ {x.meeting_date ? fill(me.turnDone, { date: day(x.meeting_date) }) : me.turnBefore}{x.pot ? ` · ${x.pot}` : ""}</p>)}
          {v.payouts.filter((p) => p.confirmed_at).map((p) => (
            <p key={p.id} className="small muted">{fcfa(p.amount)} · {p.confirmed_via === "witnessed" ? fill(me.witnessed, { date: day(p.confirmed_at!) }) : fill(me.confirmed, { date: day(p.confirmed_at!) })}</p>
          ))}
          {v.next && (
            <p className="small muted">
              {fill(me.nextMeeting, { date: day(v.next.date) })}
              <br />
              {fill(me.nextCollector, { name: v.next.collector })}
            </p>
          )}
        </section>

        <section className="stack">
          <h2>{me.history}</h2>
          <p className="small muted">{me.historyLead}</p>
          {v.history.length === 0 ? (
            <p className="muted">{me.noHistory}</p>
          ) : (
            <ul className="list">
              {v.history.map((h) => (
                <li key={h.id} className={`row hist${h.corrected ? " is-corrected" : ""}`}>
                  <span className="row-main">
                    <span className="row-title">{h.correction ? `${me.correction}: ${me.kinds[h.kind]}` : me.kinds[h.kind]}</span>
                    <span className="row-sub">
                      {day(h.date)}
                      {h.method && !h.correction ? ` · ${t.methods[h.method]}` : ""}
                      {h.correction && h.reason ? ` · “${h.reason}”` : ""}
                      {h.corrected ? ` · ${me.correctedTag}` : ""}
                    </span>
                  </span>
                  <span className={`num${PAID_KINDS.includes(h.kind) && !h.correction ? " in" : ""}`}>
                    {h.correction ? "−" : ""}{fcfa(h.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {rec && (
          <section className="card stack" id="invite">
            <h2 style={{ margin: 0 }}>{me.invite.title}</h2>
            <p className="small" style={{ margin: 0 }}>{me.invite.text}</p>
            <a className="btn btn-block" href={inviteLink(rec.group_id)}>{me.invite.cta}</a>
          </section>
        )}
        <p className="small muted">🔒 {me.privateNote}</p>
        <p className="small" style={{ margin: 0 }}>
          <a href="/app" className="official-link">{me.officialSignIn}</a>
        </p>
      </main>
      <Footer t={t} />
    </>
  );
}
