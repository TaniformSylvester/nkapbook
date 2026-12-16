"use client";
import { useActionState, useState } from "react";
import { fill, type Dict } from "@/i18n";
import type { ActionResult } from "@/lib/actions";

export function EventForm({ t, cur, members, action }: {
  t: Pick<Dict, "events" | "errors" | "money">; cur: string; members: { id: string; name: string }[];
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>;
}) {
  const [state, run, pending] = useActionState<ActionResult, FormData>(action, null);
  const [amount, setAmount] = useState("2000");
  const [forMember, setForMember] = useState("");
  const E = t.events;
  return (
    <form action={run} className="stack">
      {state?.error && <p className="error" role="alert">{t.errors[state.error]}</p>}
      <div className="field">
        <label htmlFor="title">{E.name}</label>
        <input id="title" name="title" className="input" required maxLength={120} placeholder={E.namePlaceholder} />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="kind">{E.kind}</label>
          <select id="kind" name="kind" className="input" defaultValue="death">
            {(["death", "birth", "wedding", "party", "anniversary", "visit", "other"] as const).map((k) => <option key={k} value={k}>{E.kinds[k]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="due_date">{E.due}</label>
          <input id="due_date" name="due_date" type="date" className="input" />
        </div>
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="event_date">{E.when}</label>
          <input id="event_date" name="event_date" type="date" className="input" />
        </div>
        <div className="field">
          <label htmlFor="place">{E.place}</label>
          <input id="place" name="place" className="input" maxLength={120} placeholder={E.placePlaceholder} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="guests">{E.plan.guestsNew}</label>
        <span className="hint" id="guests-hint">{E.plan.guestsNewHint}</span>
        <input id="guests" name="guests" className="input num" inputMode="numeric" aria-describedby="guests-hint"
          onChange={(e) => {
            // with a plan, each member's share comes from the budget ("Ask each member"), so don't charge the default now
            const planned = e.target.value.trim() !== "";
            if (planned && amount === "2000") setAmount("0");
            if (!planned && amount === "0") setAmount("2000");
          }} />
      </div>
      <div className="field">
        <label htmlFor="note">{E.note}</label>
        <textarea id="note" name="note" className="input" rows={2} maxLength={500} placeholder={E.notePlaceholder} />
      </div>
      <div className="field">
        <label htmlFor="for_member_id">{E.forMember}</label>
        <select id="for_member_id" name="for_member_id" className="input" value={forMember} onChange={(e) => setForMember(e.target.value)}>
          <option value="">{E.forNobody}</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="amount">{fill(E.perMember, { cur })}</label>
        <span className="hint" id="amount-hint">{E.noCollection}</span>
        <input id="amount" name="amount" className="input num" inputMode="numeric" required value={amount} onChange={(e) => setAmount(e.target.value)} aria-describedby="amount-hint" />
      </div>
      <details>
        <summary className="btn-link">{E.adjust}</summary>
        <ul className="list">
          {members.map((m) => (
            <li key={m.id} className="row">
              <label className="row-main" htmlFor={`amt_${m.id}`}>{m.name}</label>
              {/* the person the money is for doesn't pay by default */}
              <input id={`amt_${m.id}`} name={`amt_${m.id}`} key={`${m.id}-${amount}-${forMember}`} className="input num" style={{ width: 110 }}
                inputMode="numeric" defaultValue={m.id === forMember ? "0" : amount} />
            </li>
          ))}
        </ul>
      </details>
      <button className="btn btn-block" disabled={pending}>{E.create}</button>
    </form>
  );
}
