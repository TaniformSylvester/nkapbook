"use client";
import { useState } from "react";
import { parseMomoSms } from "@/lib/momo-sms";

type Strings = { label: string; placeholder: string; filled: string; partial: string; none: string };

/** "Paste your MoMo SMS": fills the claim form's amount, method and transaction ID. Nothing leaves the phone. */
export function SmsFill({ s }: { s: Strings }) {
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  function read(sms: string) {
    if (!sms.trim()) return setMsg(null);
    const r = parseMomoSms(sms);
    const set = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
      if (el) el.value = value;
    };
    if (r.amount !== null) set("claim-amount", String(r.amount));
    if (r.reference) set("claim-ref", r.reference);
    if (r.method) set("claim-method", r.method);
    const found = [r.amount !== null, Boolean(r.reference)].filter(Boolean).length;
    setMsg(found === 2 ? { text: s.filled, ok: true } : found === 1 ? { text: s.partial, ok: true } : { text: s.none, ok: false });
  }

  return (
    <div className="field">
      <label htmlFor="claim-sms">{s.label}</label>
      <textarea id="claim-sms" className="input" rows={3} placeholder={s.placeholder} maxLength={2000}
        onPaste={(e) => read(e.clipboardData.getData("text"))} onChange={(e) => read(e.target.value)} />
      {msg && <p className={msg.ok ? "note small" : "error small"} role="status" style={{ margin: 0 }}>{msg.text}</p>}
    </div>
  );
}
