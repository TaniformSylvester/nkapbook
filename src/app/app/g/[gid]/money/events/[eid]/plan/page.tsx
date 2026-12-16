import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { AmountField, MemberSelect, MethodSelect, OpId } from "@/components/Fields";
import { fill } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { planBudget } from "@/lib/event-templates";
import { getGroupContext } from "@/lib/group";
import { currencyLabel, formatMoney } from "@/lib/money";
import { addEventExpense, eventPayout } from "../../../actions";
import { ExpenseForm } from "../ExpenseForm";
import {
  addPlanItem, addTask, askMembers, bringPlanItem, recalcQuantities, removePlanItem, removeTask,
  savePlanSettings, toggleTask, unbringPlanItem, updatePlanItem, updateTask,
} from "./actions";

type Item = { id: string; item_key: string | null; label: string; unit: string; quantity: number; unit_price: number; mode: "buy" | "handover"; spent_entry_id: string | null; gift_id: string | null };
type Task = { id: string; label: string; due_date: string | null; member_id: string | null; done_at: string | null; sort: number };

export default async function PlanPage({ params }: { params: Promise<{ gid: string; eid: string }> }) {
  const { gid, eid } = await params;
  const { sb, group, lang, t } = await getGroupContext(gid);
  if (!/^[0-9a-f-]{36}$/i.test(eid)) notFound();
  const { data: ev } = await sb.from("social_events").select("*").eq("id", eid).eq("group_id", gid).maybeSingle();
  if (!ev) notFound();
  const [{ data: itemRows }, { data: taskRows }, { data: members }, { data: sum }] = await Promise.all([
    sb.from("event_plan_items").select("id, item_key, label, unit, quantity, unit_price, mode, spent_entry_id, gift_id")
      .eq("event_id", eid).is("removed_at", null).order("sort").order("created_at"),
    sb.from("event_tasks").select("id, label, due_date, member_id, done_at, sort").eq("event_id", eid).is("removed_at", null),
    sb.from("members").select("id, name").eq("group_id", gid).eq("status", "active").order("name"),
    sb.from("event_summary").select("due").eq("event_id", eid).maybeSingle(),
  ]);
  const items = ((itemRows ?? []) as Item[]).map((i) => ({ ...i, quantity: Number(i.quantity), unit_price: Number(i.unit_price) }));
  const spentIds = items.map((i) => i.spent_entry_id).filter((x): x is string => Boolean(x));
  const giftIds = items.map((i) => i.gift_id).filter((x): x is string => Boolean(x));
  const [{ data: spent }, { data: reversals }, { data: gifts }] = await Promise.all([
    spentIds.length ? sb.from("ledger_entries").select("id, amount").in("id", spentIds) : Promise.resolve({ data: [] as { id: string; amount: number }[] }),
    spentIds.length ? sb.from("ledger_entries").select("reverses_entry_id").in("reverses_entry_id", spentIds) : Promise.resolve({ data: [] as { reverses_entry_id: string }[] }),
    giftIds.length ? sb.from("event_gifts").select("id, member_id").in("id", giftIds).is("removed_at", null) : Promise.resolve({ data: [] as { id: string; member_id: string }[] }),
  ]);
  const reversed = new Set((reversals ?? []).map((r) => r.reverses_entry_id as string));
  const spentOf = new Map((spent ?? []).filter((x) => !reversed.has(x.id as string)).map((x) => [x.id as string, Number(x.amount)]));
  const giftOf = new Map((gifts ?? []).map((g) => [g.id as string, g.member_id as string]));
  const nameOf = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));

  const P = t.events.plan;
  const E = t.events;
  const f = (n: number) => formatMoney(n, lang, group.currency);
  const cur = currencyLabel(group.currency);
  const closed = Boolean(ev.closed_at);
  const payers = (members ?? []).filter((m) => m.id !== ev.for_member_id);
  const status = (i: Item) => (i.spent_entry_id && spentOf.has(i.spent_entry_id) ? "bought" : i.gift_id && giftOf.has(i.gift_id) ? "brought" : "todo");
  const budget = planBudget(items.map((i) => ({ quantity: i.quantity, unit_price: i.unit_price, mode: i.mode, brought: status(i) === "brought" })),
    Number(ev.margin_pct ?? 10), payers.length, group.currency);
  const due = Number(sum?.due ?? 0);
  const qty = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace(".", lang === "fr" ? "," : "."));
  const tasks = ((taskRows ?? []) as Task[]).sort((a, b) =>
    (a.due_date ?? "9999") < (b.due_date ?? "9999") ? -1 : (a.due_date ?? "9999") > (b.due_date ?? "9999") ? 1 : a.sort - b.sort);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Douala" });
  const memberList = (members ?? []) as { id: string; name: string }[];

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/money/events/${eid}`} title={P.title} sub={ev.title as string} />
      <main className="wrap stack">
        <section className="mm-bar stack" style={{ position: "static", margin: 0, borderRadius: "var(--radius)", gap: "var(--s2)" }}>
          <div className="mm-totals">
            <div><span className="small muted">{P.total}</span><div className="num mm-big">{f(budget.total)}</div></div>
            <div style={{ textAlign: "right" }}><span className="small muted">{fill(P.perMember, { n: payers.length })}</span><div className="num mm-big">{f(budget.perMember)}</div></div>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {P.subtotal} {f(budget.subtotal)} · {fill(P.margin, { pct: Number(ev.margin_pct ?? 10) })} {f(budget.margin)}
            {ev.guests ? ` · ${fill(P.forGuests, { n: ev.guests as number })}` : ""}
          </p>
        </section>

        {budget.unpriced > 0 && (
          <p className="note small" style={{ margin: 0 }}>
            {fill(P.unpriced, { n: budget.unpriced })} <Link href={`/app/g/${gid}/money/events/prices?back=${eid}`}>{P.pricesLink}</Link>
          </p>
        )}

        {!closed && (due > 0 ? (
          <p className="small" style={{ margin: 0 }}>✓ {fill(P.asked, { amount: f(due) })}</p>
        ) : budget.perMember > 0 && (
          <ActionForm action={askMembers.bind(null, gid, eid, budget.perMember, P.askedOk)} errors={t.errors} submit={fill(P.askMembers, { amount: f(budget.perMember) })}>
            {null}
          </ActionForm>
        ))}

        <details className="card">
          <summary className="btn-link">{P.settings}</summary>
          <div className="stack" style={{ marginTop: "var(--s3)" }}>
            <ActionForm action={savePlanSettings.bind(null, gid, eid)} errors={t.errors} submit={P.save} okText={t.money.saved}>
              <div className="grid2">
                <div className="field">
                  <label htmlFor="guests">{P.guests}</label>
                  <input id="guests" name="guests" className="input num" inputMode="numeric" required defaultValue={(ev.guests as number | null) ?? ""} />
                </div>
                <div className="field">
                  <label htmlFor="margin_pct">{P.marginLabel}</label>
                  <input id="margin_pct" name="margin_pct" className="input num" inputMode="numeric" required defaultValue={Number(ev.margin_pct ?? 10)} />
                </div>
              </div>
            </ActionForm>
            {ev.guests && !closed && (
              <form action={recalcQuantities.bind(null, gid, eid)} className="stack" style={{ gap: "var(--s1)" }}>
                <button className="btn btn-ghost btn-block">{fill(P.recalc, { n: ev.guests as number })}</button>
                <span className="hint">{P.recalcHint}</span>
              </form>
            )}
            <Link href={`/app/g/${gid}/money/events/prices?back=${eid}`} className="small">{P.prices}</Link>
          </div>
        </details>

        <section className="stack" id="items">
          <h2 style={{ margin: 0 }}>{P.budget}</h2>
          <ul className="list">
            {items.map((i) => {
              const st = status(i);
              const lineTotal = Math.round(i.quantity * i.unit_price);
              const handover = i.mode === "handover" && Boolean(ev.for_member_id);
              return (
                <li key={i.id} className="row" style={{ flexWrap: "wrap", gap: "var(--s2)" }}>
                  <span className="row-main">
                    <span className="row-title">{st === "bought" ? "✓ " : ""}{i.label}</span>
                    <span className="row-sub">
                      {i.unit_price > 0
                        ? fill(P.line, { qty: qty(i.quantity), unit: i.unit, price: f(i.unit_price), total: f(lineTotal) })
                        : `${qty(i.quantity)} ${i.unit} · ${P.noPrice}`}
                    </span>
                    {st === "bought" && <span className="row-sub">{fill(P.plannedSpent, { planned: f(lineTotal), spent: f(spentOf.get(i.spent_entry_id!) ?? 0) })}</span>}
                    {st === "brought" && <span className="row-sub">🎁 {fill(P.broughtBy, { name: nameOf.get(giftOf.get(i.gift_id!)!) ?? "?" })}</span>}
                  </span>
                  <span className={`num${st === "brought" ? " muted" : ""}`} style={st === "brought" ? { textDecoration: "line-through" } : undefined}>{i.unit_price > 0 ? f(lineTotal) : "—"}</span>
                  {!closed && st === "todo" && (
                    <div className="stack" style={{ flexBasis: "100%", gap: "var(--s1)" }}>
                      <details>
                        <summary className="btn-link small">{P.change}</summary>
                        <ActionForm action={updatePlanItem.bind(null, gid, eid, i.id)} errors={t.errors} submit={P.save}>
                          <div className="grid2">
                            <div className="field">
                              <label htmlFor={`q-${i.id}`}>{P.quantity}</label>
                              <input id={`q-${i.id}`} name="quantity" className="input num" inputMode="decimal" required defaultValue={qty(i.quantity)} />
                            </div>
                            <div className="field">
                              <label htmlFor={`p-${i.id}`}>{fill(P.unitPrice, { unit: i.unit || "1", cur })}</label>
                              <input id={`p-${i.id}`} name="unit_price" className="input num" inputMode="numeric" defaultValue={i.unit_price || ""} />
                            </div>
                          </div>
                          {i.item_key && <label className="check"><input type="checkbox" name="save_price" defaultChecked /> {P.savePrice}</label>}
                        </ActionForm>
                      </details>
                      <details>
                        <summary className="btn-link small">{handover ? P.handoverIt : P.boughtIt}</summary>
                        {handover ? (
                          <ActionForm action={eventPayout.bind(null, gid, eid)} errors={t.errors} submit={P.handoverIt}>
                            <OpId />
                            <input type="hidden" name="plan_item_id" value={i.id} />
                            <div className="grid2">
                              <AmountField label={fill(t.money.amount, { cur })} id={`h-${i.id}`} defaultValue={lineTotal || undefined} />
                              <MethodSelect t={t} id={`hm-${i.id}`} />
                            </div>
                          </ActionForm>
                        ) : (
                          <ExpenseForm t={{ events: t.events, errors: t.errors, money: t.money, methods: t.methods }} gid={gid} eid={eid} cur={cur}
                            action={addEventExpense.bind(null, gid, eid)} prefix={`b-${i.id}`} defaultLabel={i.label}
                            defaultAmount={lineTotal} planItemId={i.id} submit={P.boughtIt} />
                        )}
                      </details>
                      <details>
                        <summary className="btn-link small">{P.brings}</summary>
                        <ActionForm action={bringPlanItem.bind(null, gid, eid, i.id)} errors={t.errors} submit={P.save}>
                          <MemberSelect members={memberList} label={E.giftWho} id={`m-${i.id}`} />
                        </ActionForm>
                      </details>
                      <form action={removePlanItem.bind(null, gid, eid, i.id)}>
                        <button className="btn-link small">{E.remove}</button>
                      </form>
                    </div>
                  )}
                  {!closed && st === "brought" && (
                    <form action={unbringPlanItem.bind(null, gid, eid, i.id)} style={{ flexBasis: "100%" }}>
                      <button className="btn-link small">{P.undo}</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          {!closed && (
            <details className="card">
              <summary className="btn-link">{P.addItem}</summary>
              <ActionForm action={addPlanItem.bind(null, gid, eid)} errors={t.errors} submit={P.addItem}>
                <div className="field">
                  <label htmlFor="new-label">{P.itemName}</label>
                  <input id="new-label" name="label" className="input" required maxLength={120} />
                </div>
                <div className="grid2">
                  <div className="field">
                    <label htmlFor="new-qty">{P.quantity}</label>
                    <input id="new-qty" name="quantity" className="input num" inputMode="decimal" defaultValue="1" />
                  </div>
                  <div className="field">
                    <label htmlFor="new-unit">{P.unit}</label>
                    <input id="new-unit" name="unit" className="input" maxLength={40} placeholder={P.unitPlaceholder} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="new-price">{fill(P.unitPrice, { unit: "1", cur })}</label>
                  <input id="new-price" name="unit_price" className="input num" inputMode="numeric" />
                </div>
              </ActionForm>
            </details>
          )}
        </section>

        <section className="stack" id="jobs">
          <h2 style={{ margin: 0 }}>{P.jobs}</h2>
          {tasks.length === 0 ? <p className="muted" style={{ margin: 0 }}>{P.noJobs}</p> : (
            <ul className="list">
              {tasks.map((x) => {
                const late = !x.done_at && x.due_date !== null && x.due_date < today;
                return (
                  <li key={x.id} className="row" style={{ flexWrap: "wrap", gap: "var(--s2)" }}>
                    <form action={toggleTask.bind(null, gid, eid, x.id, !x.done_at)}>
                      <button className={`mm-att${x.done_at ? " att-present" : ""}`} aria-label={`${x.label}: ${x.done_at ? P.done : P.undo}`} disabled={closed}>
                        {x.done_at ? "✓" : "○"}
                      </button>
                    </form>
                    <span className="row-main">
                      <span className="row-title" style={x.done_at ? { textDecoration: "line-through" } : undefined}>{x.label}</span>
                      <span className="row-sub">
                        {x.due_date ? fmtDate(lang, x.due_date, { weekday: "short", day: "numeric", month: "short" }) : ""}
                        {late && <strong style={{ color: "var(--danger)" }}> · {P.late}</strong>}
                        {x.member_id && nameOf.get(x.member_id) ? ` · ${nameOf.get(x.member_id)}` : ""}
                      </span>
                    </span>
                    {!closed && (
                      <details style={{ flexBasis: "100%" }}>
                        <summary className="btn-link small">{P.change}</summary>
                        <ActionForm action={updateTask.bind(null, gid, eid, x.id)} errors={t.errors} submit={P.save}>
                          <div className="field">
                            <label htmlFor={`tl-${x.id}`}>{P.jobName}</label>
                            <input id={`tl-${x.id}`} name="label" className="input" required maxLength={200} defaultValue={x.label} />
                          </div>
                          <div className="grid2">
                            <div className="field">
                              <label htmlFor={`td-${x.id}`}>{P.due}</label>
                              <input id={`td-${x.id}`} name="due_date" type="date" className="input" defaultValue={x.due_date ?? ""} />
                            </div>
                            <div className="field">
                              <label htmlFor={`tm-${x.id}`}>{P.who}</label>
                              <select id={`tm-${x.id}`} name="member_id" className="input" defaultValue={x.member_id ?? ""}>
                                <option value="">{P.nobody}</option>
                                {memberList.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                              </select>
                            </div>
                          </div>
                        </ActionForm>
                        <form action={removeTask.bind(null, gid, eid, x.id)}>
                          <button className="btn-link small">{E.remove}</button>
                        </form>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!closed && (
            <details className="card">
              <summary className="btn-link">{P.addJob}</summary>
              <ActionForm action={addTask.bind(null, gid, eid)} errors={t.errors} submit={P.addJob}>
                <div className="field">
                  <label htmlFor="job-label">{P.jobName}</label>
                  <input id="job-label" name="label" className="input" required maxLength={200} />
                </div>
                <div className="grid2">
                  <div className="field">
                    <label htmlFor="job-due">{P.due}</label>
                    <input id="job-due" name="due_date" type="date" className="input" />
                  </div>
                  <div className="field">
                    <label htmlFor="job-who">{P.who}</label>
                    <select id="job-who" name="member_id" className="input" defaultValue="">
                      <option value="">{P.nobody}</option>
                      {memberList.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </div>
                </div>
              </ActionForm>
            </details>
          )}
        </section>
      </main>
    </>
  );
}
