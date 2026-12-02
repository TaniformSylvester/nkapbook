// A WhatsApp receipt for one member after a meeting: what the group received from them, in their language.
import { fill, getDict, type Lang } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { Method, SnapMember } from "@/lib/offline/types";

export type ReceiptData = {
  name: string;
  group: string;
  date: string; // meeting date
  currency: string;
  contributions: { amount: number; method: Method; ref: string | null }[];
  fines: number;
  loans: number;
  payout: number; // handed to them at this meeting (collector)
  owingAfter: number; // contributions still owed after this meeting
  url?: string | null;
};

/** What a member paid (and received) at a meeting, from the meeting snapshot. */
export function receiptFrom(m: SnapMember, payout: number) {
  return {
    contributions: m.payments.filter((p) => !p.reversed).map((p) => ({ amount: p.amount, method: p.method, ref: p.momo_ref })),
    fines: m.fines_paid_today,
    loans: m.loans_paid_today,
    payout,
    owingAfter: Math.max(0, m.owing_before + m.due_today - m.paid_today),
  };
}

export const hasReceipt = (r: Pick<ReceiptData, "contributions" | "fines" | "loans" | "payout">) =>
  r.contributions.length > 0 || r.fines > 0 || r.loans > 0 || r.payout > 0;

export function composeReceipt(lang: Lang, d: ReceiptData): string {
  const D = getDict(lang);
  const m = D.receipts.msg;
  const f = (n: number) => formatMoney(n, lang, d.currency);
  const first = d.name.trim().split(/\s+/)[0] ?? d.name;
  const lines = [fill(m.head, { name: first, group: d.group, date: fmtDate(lang, d.date, { weekday: "long", day: "numeric", month: "long" }) })];
  for (const c of d.contributions) {
    const how = D.methods[c.method] + (c.ref ? ` ${c.ref}` : "");
    lines.push(fill(m.contribution, { amount: f(c.amount), how }));
  }
  if (d.fines > 0) lines.push(fill(m.fines, { amount: f(d.fines) }));
  if (d.loans > 0) lines.push(fill(m.loans, { amount: f(d.loans) }));
  const total = d.contributions.reduce((a, c) => a + c.amount, 0) + d.fines + d.loans;
  if (total > 0) lines.push(fill(m.total, { amount: f(total) }));
  if (d.payout > 0) lines.push("", fill(m.payout, { amount: f(d.payout) }));
  lines.push("", d.owingAfter > 0 ? fill(m.owing, { amount: f(d.owingAfter) }) : m.clear);
  if (d.url) lines.push(fill(m.link, { url: d.url }));
  lines.push("", m.footer);
  return lines.join("\n");
}
