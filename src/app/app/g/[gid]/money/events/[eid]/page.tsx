import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { AmountField, MemberSelect, MethodSelect, OpId } from "@/components/Fields";
import { fill } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import Link from "next/link";
import { composeEventMessage } from "@/lib/event-report";
import { TEMPLATES, isEventKind, planBudget } from "@/lib/event-templates";
import { getGroupContext } from "@/lib/group";
import { currencyLabel, formatMoney } from "@/lib/money";
import { ATTENDANCE, type Attendance } from "@/lib/offline/types";
import { waLink } from "@/lib/whatsapp";
import {
  addEventExpense, addEventGift, applyEventFines, closeEvent, eventPayout, payEvent,
  removeEventExpense, removeEventGift, reopenEvent, setEventAttendance,
} from "../../actions";
import { ExpenseForm } from "./ExpenseForm";
import { makePlan } from "./plan/actions";

type Entry = { id: string; kind: string; amount: number; note: string | null; receipt_path: string | null; reverses_entry_id: string | null; recorded_at: string };

export default async function EventPage({ params }: { params: Promise<{ gid: string; eid: string }> }) {
  const { gid, eid } = await params;
  const { sb, group, lang, t } = await getGroupContext(gid);
  if (!/^[0-9a-f-]{36}$/i.test(eid)) notFound();
  const { data: ev } = await sb.from("social_events").select("*").eq("id", eid).eq("group_id", gid).maybeSingle();
  if (!ev) notFound();
  const [{ data: rows }, { data: sum }, { data: entries }, { data: gifts }, { data: att }, { data: members }, { data: rules }, { data: forMember }, { data: planItems }, { data: planTasks }] = await Promise.all([
    sb.from("event_balances").select("member_id, member_name, due, paid").eq("event_id", eid).order("member_name"),
    sb.from("event_summary").select("due, collected, handed_over, spent, moved_to_fund, balance").eq("event_id", eid).maybeSingle(),
    sb.from("ledger_entries").select("id, kind, amount, note, receipt_path, reverses_entry_id, recorded_at").eq("event_id", eid).in("kind", ["event_expense", "event_payout"]).order("recorded_at"),
    sb.from("event_gifts").select("id, member_id, description").eq("event_id", eid).is("removed_at", null).order("created_at"),
    sb.from("event_attendance").select("member_id, status").eq("event_id", eid),
    sb.from("members").select("id, name").eq("group_id", gid).eq("status", "active").order("name"),
    sb.from("fine_rules").select("amount").eq("group_id", gid).eq("type", "absence").eq("active", true),
    ev.for_member_id ? sb.from("members").select("name").eq("id", ev.for_member_id).maybeSingle() : Promise.resolve({ data: null }),
    sb.from("event_plan_items").select("quantity, unit_price, mode, spent_entry_id, gift_id").eq("event_id", eid).is("removed_at", null),
    sb.from("event_tasks").select("done_at").eq("event_id", eid).is("removed_at", null),
  ]);
  const f = (n: number) => formatMoney(n, lang, group.currency);
  const day = (d: string) => fmtDate(lang, d, { weekday: "short", day: "numeric", month: "long" });
  const E = t.events;
  const cur = currencyLabel(group.currency);
  const s = { due: 0, collected: 0, handed_over: 0, spent: 0, moved_to_fund: 0, balance: 0, ...(sum ?? {}) } as Record<string, number>;
  const n = (k: string) => Number(s[k] ?? 0);
  const forName = (forMember as { name: string } | null)?.name;
  const closed = Boolean(ev.closed_at);
  const nameOf = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));

  // Spending lines still standing: not a correction, not corrected, not the move to the savings fund.
  const all = (entries ?? []) as Entry[];
  const reversed = new Set(all.filter((e) => e.reverses_entry_id).map((e) => e.reverses_entry_id));
  const standing = all.filter((e) => !e.reverses_entry_id && !reversed.has(e.id));
  const lines = standing.filter((e) => e.kind === "event_expense" && e.id !== ev.transfer_entry_id);
  const handovers = standing.filter((e) => e.kind === "event_payout");
  const paths = lines.map((l) => l.receipt_path).filter((p): p is string => Boolean(p));
  const signed = new Map<string, string>();
  if (paths.length > 0) {
    const { data: urls } = await sb.storage.from("receipts").createSignedUrls(paths, 3600);
    for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
  }
  const status = new Map((att ?? []).map((a) => [a.member_id as string, a.status as Attendance]));
  const absent = [...status.values()].filter((x) => x === "absent").length;
  const fineEach = (rules ?? []).reduce((a, r) => a + Number(r.amount), 0);
  const nextStatus = (a: Attendance | undefined): Attendance => (a ? ATTENDANCE[(ATTENDANCE.indexOf(a) + 1) % ATTENDANCE.length]! : "present");
  const giftList = (gifts ?? []).map((g) => ({ id: g.id as string, name: nameOf.get(g.member_id as string) ?? "?", description: g.description as string }));

  const hasPlan = (planItems ?? []).length > 0 || (planTasks ?? []).length > 0;
  const payers = (members ?? []).filter((m) => m.id !== ev.for_member_id).length;
  const { total: planTotal, perMember: planPer } = planBudget((planItems ?? []).map((i) => ({
    quantity: Number(i.quantity), unit_price: Number(i.unit_price), mode: i.mode as "buy" | "handover", brought: Boolean(i.gift_id),
  })), Number(ev.margin_pct ?? 10), payers, group.currency);
  const itemsDone = (planItems ?? []).filter((i) => (i.spent_entry_id && !reversed.has(i.spent_entry_id as string)) || i.gift_id).length;
  const tasksDone = (planTasks ?? []).filter((x) => x.done_at).length;
  const message = composeEventMessage(group.language, {
    group: group.name, currency: group.currency, title: ev.title as string,
    eventDate: ev.event_date as string | null, place: ev.place as string | null, note: ev.note as string | null,
    dueDate: ev.due_date as string | null, closed, balanceTo: ev.balance_to as "fund" | "carry" | null,
    due: n("due"), collected: n("collected"), handedOver: n("handed_over"), handedTo: forName ?? null,
    spent: n("spent"), movedToFund: n("moved_to_fund"),
    lines: lines.map((l) => ({ label: l.note ?? "", amount: Number(l.amount) })),
    gifts: giftList,
    owers: (rows ?? []).map((r) => ({ name: r.member_name as string, amount: Number(r.due) - Number(r.paid) })),
    budget: hasPlan ? planTotal : undefined,
    perMember: hasPlan ? planPer : undefined,
  });
  const left = n("collected") - n("handed_over") - n("spent");
  const sub = [E.kinds[ev.kind as keyof typeof E.kinds], forName, closed ? E.closed : null].filter(Boolean).join(" · ");

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/money/events`} title={ev.title as string} sub={sub} />
      <main className="wrap stack">
        {(ev.event_date || ev.place || ev.note) && (
          <div className="card stack" style={{ gap: "var(--s1)" }}>
            {(ev.event_date || ev.place) && (
              <p style={{ margin: 0, fontWeight: 600 }}>{[ev.event_date ? day(ev.event_date as string) : null, ev.place as string | null].filter(Boolean).join(" · ")}</p>
            )}
            {ev.note && <p className="small" style={{ margin: 0 }}>{ev.note as string}</p>}
          </div>
        )}

        {hasPlan ? (
          <Link href={`/app/g/${gid}/money/events/${eid}/plan`} className="card stack" style={{ gap: "var(--s1)", textDecoration: "none", color: "inherit" }}>
            <strong>📋 {E.plan.open} →</strong>
            <span className="small muted">{fill(E.plan.summary, {
              total: f(planTotal), bought: itemsDone, items: (planItems ?? []).length, done: tasksDone, tasks: (planTasks ?? []).length,
            })}</span>
          </Link>
        ) : !closed && (
          <details className="card">
            <summary className="btn-link">📋 {E.plan.make}</summary>
            <div className="stack" style={{ marginTop: "var(--s2)" }}>
              <p className="small muted" style={{ margin: 0 }}>{E.plan.makeLead}</p>
              <ActionForm action={makePlan.bind(null, gid, eid)} errors={t.errors} submit={E.plan.make}>
                <div className="field">
                  <label htmlFor="plan-guests">{E.plan.guests}</label>
                  <input id="plan-guests" name="guests" className="input num" inputMode="numeric" required
                    defaultValue={(ev.guests as number | null) ?? TEMPLATES[isEventKind(ev.kind as unknown) ? (ev.kind as keyof typeof TEMPLATES) : "other"].guests} />
                  <span className="hint">{E.plan.guestsHint}</span>
                </div>
              </ActionForm>
            </div>
          </details>
        )}

        <div className="mm-bar" style={{ position: "static", margin: 0, borderRadius: "var(--radius)" }}>
          <div className="mm-totals">
            <div><span className="small muted">{t.live.collected}</span><div className="num mm-big">{f(n("collected"))}</div></div>
            <div style={{ textAlign: "right" }}><span className="small muted">{E.expected}</span><div className="num">{f(n("due"))}</div></div>
          </div>
          <div className="mm-totals" style={{ marginTop: "var(--s2)" }}>
            <div><span className="small muted">{E.spent}</span><div className="num">{f(n("spent"))}</div></div>
            {n("handed_over") > 0 && (
              <div style={{ textAlign: "right" }}><span className="small muted">{fill(E.handedTo, { name: forName ?? "" })}</span><div className="num">{f(n("handed_over"))}</div></div>
            )}
          </div>
          <div className="mm-totals" style={{ marginTop: "var(--s2)", borderTop: "1px solid rgba(255,255,255,.2)", paddingTop: "var(--s2)" }}>
            {left < 0 ? (
              <div style={{ color: "#ff8a80" }}><span className="small">{E.overspent}</span><div className="num mm-big">{f(-left)}</div></div>
            ) : (
              <div><span className="small muted">{E.balance}</span><div className="num mm-big">{f(Math.max(0, n("balance")))}</div></div>
            )}
          </div>
        </div>

        {(rows ?? []).length > 0 && (
          <ul className="list">
            {(rows ?? []).map((r) => {
              const owe = Number(r.due) - Number(r.paid);
              return (
                <li key={r.member_id as string} className="mm-line">
                  <span className="mm-name" style={{ cursor: "default" }}>
                    <span className="row-title">{r.member_name as string}</span>
                    <span className="row-sub">{fill(t.live.paidOfDue, { paid: f(Number(r.paid)), due: f(Number(r.due)) })}</span>
                  </span>
                  {owe > 0 ? (
                    <form action={payEvent.bind(null, gid, eid, r.member_id as string, owe, randomUUID())}>
                      <button className="btn mm-pay">{fill(E.pay, { amount: f(owe) })}</button>
                    </form>
                  ) : <span className="mm-paid">✓ {E.paid}</span>}
                </li>
              );
            })}
          </ul>
        )}

        {forName && (
          <section className="mm-collector stack">
            {handovers.map((h) => (
              <div key={h.id}>
                <p style={{ margin: 0 }}>✓ {fill(E.handedOver, { amount: f(Number(h.amount)) })} · {fmtDate(lang, h.recorded_at, { day: "numeric", month: "short" })}</p>
                {!closed && (
                  <details>
                    <summary className="btn-link small">{E.remove}</summary>
                    <ActionForm action={removeEventExpense.bind(null, gid, eid, h.id)} errors={t.errors} submit={E.remove}>
                      <OpId />
                      <div className="field">
                        <label htmlFor={`why-${h.id}`}>{E.removeReason}</label>
                        <input id={`why-${h.id}`} name="reason" className="input" required minLength={3} maxLength={500} />
                      </div>
                    </ActionForm>
                  </details>
                )}
              </div>
            ))}
            {!closed && <ActionForm action={eventPayout.bind(null, gid, eid)} errors={t.errors} submit={fill(E.handOver, { name: forName })} okText={t.money.saved}>
              <OpId />
              <div className="grid2">
                <AmountField label={fill(t.money.amount, { cur })} defaultValue={Math.max(0, left) || undefined} />
                <MethodSelect t={t} />
              </div>
            </ActionForm>}
          </section>
        )}

        <section className="card stack" id="spending">
          <h2 style={{ margin: 0 }}>{E.spending}</h2>
          <p className="small muted" style={{ margin: 0 }}>{E.spendingLead}</p>
          {lines.length === 0 ? <p className="muted" style={{ margin: 0 }}>{E.noSpending}</p> : (
            <ul className="list">
              {lines.map((l) => (
                <li key={l.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span className="row-main">
                    <span className="row-title">{l.note}</span>
                    <span className="row-sub">
                      {fmtDate(lang, l.recorded_at, { day: "numeric", month: "short" })}
                      {l.receipt_path && signed.get(l.receipt_path) && <> · <a href={signed.get(l.receipt_path)} target="_blank" rel="noreferrer">{E.seeReceipt}</a></>}
                    </span>
                  </span>
                  <span className="num">{f(Number(l.amount))}</span>
                  {!closed && (
                    <details style={{ flexBasis: "100%" }}>
                      <summary className="btn-link small">{E.remove}</summary>
                      <ActionForm action={removeEventExpense.bind(null, gid, eid, l.id)} errors={t.errors} submit={E.remove}>
                        <OpId />
                        <div className="field">
                          <label htmlFor={`why-${l.id}`}>{E.removeReason}</label>
                          <input id={`why-${l.id}`} name="reason" className="input" required minLength={3} maxLength={500} />
                        </div>
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
              <li className="row"><span className="row-main row-title">{t.dashboard.total}</span><span className="num">{f(n("spent"))}</span></li>
            </ul>
          )}
          {!closed && (
            <ExpenseForm t={{ events: t.events, errors: t.errors, money: t.money, methods: t.methods }} gid={gid} eid={eid} cur={cur}
              action={addEventExpense.bind(null, gid, eid)} />
          )}
        </section>

        <section className="card stack" id="gifts">
          <h2 style={{ margin: 0 }}>{E.gifts}</h2>
          <p className="small muted" style={{ margin: 0 }}>{E.giftsLead}</p>
          {giftList.length === 0 ? <p className="muted" style={{ margin: 0 }}>{E.noGifts}</p> : (
            <ul className="list">
              {giftList.map((g) => (
                <li key={g.id} className="row">
                  <span className="row-main">
                    <span className="row-title">{g.name}</span>
                    <span className="row-sub">{g.description}</span>
                  </span>
                  {!closed && (
                    <form action={removeEventGift.bind(null, gid, eid, g.id)}>
                      <button className="btn-link small">{E.remove}</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!closed && (
            <ActionForm action={addEventGift.bind(null, gid, eid)} errors={t.errors} submit={E.addGift}>
              <OpId />
              <MemberSelect members={(members ?? []) as { id: string; name: string }[]} label={E.giftWho} id="gift-member" />
              <div className="field">
                <label htmlFor="gift-what">{E.giftWhat}</label>
                <input id="gift-what" name="description" className="input" required maxLength={200} placeholder={E.giftPlaceholder} />
              </div>
            </ActionForm>
          )}
        </section>

        <section className="card stack" id="attendance">
          <h2 style={{ margin: 0 }}>{E.attendance}</h2>
          <p className="small muted" style={{ margin: 0 }}>{E.attendanceLead}</p>
          <ul className="list">
            {(members ?? []).map((m) => {
              const a = status.get(m.id as string);
              return (
                <li key={m.id as string} className="row">
                  <span className="row-main row-title">{m.name as string}</span>
                  <form action={setEventAttendance.bind(null, gid, eid, m.id as string, nextStatus(a))}>
                    <button className={`mm-att${a ? ` att-${a}` : ""}`} aria-label={`${m.name}: ${a ? t.attendance[a] : t.attendance.none}`}>
                      {a ? t.attendance[a] : t.attendance.ask}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
          {fineEach > 0 && absent > 0 && (
            <ActionForm action={applyEventFines.bind(null, gid, eid, E.fined)} errors={t.errors} submit={fill(E.fineAbsent, { amount: f(fineEach) })}>
              {null}
            </ActionForm>
          )}
        </section>

        <section className="card stack" id="close">
          {closed ? (
            <>
              <p style={{ margin: 0 }}>
                {fill(E.closedOn, { date: day(ev.closed_at as string) })}{" "}
                {n("moved_to_fund") > 0 ? fill(E.wentToFund, { amount: f(n("moved_to_fund")) }) : left > 0 ? E.carried : ""}
              </p>
              <form action={reopenEvent.bind(null, gid, eid)}>
                <button className="btn btn-ghost btn-block">{E.reopen}</button>
              </form>
            </>
          ) : (
            <>
              <h2 style={{ margin: 0 }}>{E.close}</h2>
              <p className="small muted" style={{ margin: 0 }}>{E.closeLead}</p>
              <ActionForm action={closeEvent.bind(null, gid, eid)} errors={t.errors} submit={E.close}>
                {left > 0 && (
                  <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="label">{fill(E.balanceTo, { amount: f(left) })}</legend>
                    <label className="check"><input type="radio" name="balance_to" value="fund" defaultChecked /> {E.toFund}</label>
                    <label className="check"><input type="radio" name="balance_to" value="carry" /> {E.carry}</label>
                  </fieldset>
                )}
              </ActionForm>
            </>
          )}
        </section>

        <a className="btn btn-gold btn-block" href={waLink(null, message)} target="_blank" rel="noreferrer">{E.share}</a>
        <pre className="wa-preview small">{message}</pre>
      </main>
    </>
  );
}
