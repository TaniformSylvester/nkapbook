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
import { claimPayment, confirmPayout } from "./actions";

// Private page: never indexed, never cached by shared caches (see next.config.ts headers).
export const metadata: Metadata = {
  title: { absolute: "My NkapBook" },
  description: "Your private njangi record. Keep this link to yourself.",
  robots: { index: false, follow: false },
  openGraph: { title: "My NkapBook", description: "Your private njangi record. Keep this link to yourself." },
};
export const dynamic = "force-dynamic";

type Kind = "contribution_due" | "contribution_paid" | "payout" | "fine_charged" | "fine_paid" | "loan_disbursed" | "loan_interest"
  | "loan_repaid" | "event_due" | "event_paid" | "event_payout" | "event_expense" | "fund_deposit" | "fund_withdrawal";
type MemberEvent = {
  id: string; title: string; kind: string; event_date: string | null; place: string | null; note: string | null;
  due_date: string | null; closed_at: string | null; balance_to: "fund" | "carry" | null; for_me: boolean;
  my_due: number; my_paid: number; my_gifts: string[]; attendance: "present" | "absent" | "late" | "excused" | null;
  report: null | {
    collected: number; handed_over: number; spent: number; moved_to_fund: number; balance: number;
    lines: { id: string; label: string; amount: number; receipt: string | null }[];
    gifts: { name: string; description: string }[];
  };
};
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
  let events: MemberEvent[] = [];
  const receipts = new Map<string, string>();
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
  if (v.status === "ok") {
    // Events are extra: if this part fails, the rest of the page still shows.
    try {
      const { data: ev } = await supabaseAdmin().rpc("member_events", { p_token: token });
      events = Array.isArray(ev) ? (ev as MemberEvent[]) : [];
      const paths = events.flatMap((e) => e.report?.lines.map((l) => l.receipt) ?? []).filter((x): x is string => Boolean(x));
      if (paths.length > 0) {
        const { data: urls } = await supabaseAdmin().storage.from("receipts").createSignedUrls(paths, 3600);
        for (const u of urls ?? []) if (u.path && u.signedUrl) receipts.set(u.path, u.signedUrl);
      }
    } catch (e) {
      console.error("member_events failed", e);
      events = [];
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

        <section className="card stack" id="paid">
          <h2 style={{ margin: 0 }}>{me.claim.title}</h2>
          <p className="small muted" style={{ margin: 0 }}>{me.claim.lead}</p>
          {claimResult && (
            <p className={claimResult === "ok" ? "note small" : "error small"} role={claimResult === "ok" ? "status" : "alert"} style={{ margin: 0 }}>
              {me.claim.results[claimResult]}
            </p>
          )}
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

        {events.length > 0 && (
          <section className="stack" id="events">
            <h2>{me.eventsTitle}</h2>
            {events.map((e) => {
              const owe = Math.max(0, e.my_due - e.my_paid);
              const r = e.report;
              const left = r ? r.collected - r.handed_over - r.spent : 0;
              return (
                <article key={e.id} className="card stack" style={{ gap: "var(--s2)" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>{e.title}</h3>
                    <p className="small muted" style={{ margin: 0 }}>
                      {[t.events.kinds[e.kind as keyof typeof t.events.kinds], e.event_date ? day(e.event_date) : null, e.place, e.closed_at ? t.events.closed : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {e.note && <p className="small" style={{ margin: 0 }}>{e.note}</p>}
                  {e.for_me && <p className="note small" style={{ margin: 0 }}>{me.forYou}</p>}
                  {owe > 0 && (
                    <p className="error" style={{ margin: 0 }}>
                      {fill(me.youOwe, { amount: fcfa(owe) })}{e.due_date ? ` · ${fill(t.events.msg.payBy, { date: day(e.due_date) })}` : ""}
                    </p>
                  )}
                  {owe === 0 && e.my_paid > 0 && <p className="small" style={{ margin: 0 }}>✓ {fill(me.youPaid, { amount: fcfa(e.my_paid) })}</p>}
                  {e.my_gifts.map((g) => <p key={g} className="small" style={{ margin: 0 }}>{fill(me.youBring, { what: g })}</p>)}
                  {e.attendance && <p className="small muted" style={{ margin: 0 }}>{fill(me.attendance, { status: t.attendance[e.attendance] })}</p>}
                  {r && (
                    <details>
                      <summary className="btn-link">{t.events.msg.report.replace(/:\s*$/, "")}</summary>
                      <ul className="list">
                        <li className="row"><span className="row-main">{t.live.collected}</span><span className="num in">{fcfa(r.collected)}</span></li>
                        {r.handed_over > 0 && <li className="row"><span className="row-main">{fill(t.events.handedOver, { amount: fcfa(r.handed_over) })}</span></li>}
                        {r.lines.map((l) => (
                          <li key={l.id} className="row">
                            <span className="row-main">
                              {l.label}
                              {l.receipt && receipts.get(l.receipt) && <> · <a href={receipts.get(l.receipt)} target="_blank" rel="noreferrer">{t.events.seeReceipt}</a></>}
                            </span>
                            <span className="num">{fcfa(l.amount)}</span>
                          </li>
                        ))}
                        <li className="row"><span className="row-main row-title">{left < 0 ? t.events.overspent : t.events.balance}</span><span className="num">{fcfa(Math.abs(left))}</span></li>
                      </ul>
                      {left > 0 && <p className="small muted">{r.moved_to_fund > 0 ? fill(t.events.wentToFund, { amount: fcfa(r.moved_to_fund) }) : t.events.carried}</p>}
                      {r.gifts.length > 0 && (
                        <>
                          <p className="small" style={{ marginBottom: 0 }}>{t.events.gifts}</p>
                          <ul className="small" style={{ marginTop: 0 }}>
                            {r.gifts.map((g, i) => <li key={i}>{g.name}: {g.description}</li>)}
                          </ul>
                        </>
                      )}
                    </details>
                  )}
                </article>
              );
            })}
          </section>
        )}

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
        <p className="small muted">🔒 {me.privateNote}</p>
        <p className="small" style={{ margin: 0 }}>
          <a href="/app" className="official-link">{me.officialSignIn}</a>
        </p>
      </main>
      <Footer t={t} />
    </>
  );
}
