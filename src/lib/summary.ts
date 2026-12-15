// The meeting summary a secretary posts in the group's WhatsApp after a meeting.
// Group-level facts; who still owes is shown with amounts, names only, or left out, as the officials choose.
import { fill, getDict, type Lang } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { Snapshot } from "@/lib/offline/types";

export type OwingMode = "amounts" | "names" | "none";
export const OWING_MODES: OwingMode[] = ["names", "amounts", "none"];

export type SummaryInput = {
  group: string;
  currency: string;
  snapshot: Snapshot;
  fund?: number | null; // savings fund balance
  next?: { date: string; name: string | null } | null;
  approvedBy?: string[]; // officials who signed off the records
  /** Group events still open: what's coming, and who still has to pay for it. */
  events?: { title: string; date: string | null; place: string | null; due: number; paid: number; owers: { name: string; amount: number }[] }[];
};

export function composeSummary(lang: Lang, d: SummaryInput, owing: OwingMode): string {
  const m = getDict(lang).summary.msg;
  const f = (n: number) => formatMoney(n, lang, d.currency);
  const s = d.snapshot;
  const active = s.members.filter((x) => x.status === "active");
  const due = s.members.reduce((a, x) => a + x.due_today, 0);
  const paid = s.members.reduce((a, x) => a + x.paid_today, 0);
  const marked = active.filter((x) => x.attendance);
  const present = active.filter((x) => x.attendance === "present" || x.attendance === "late").length;
  const fines = s.members.reduce((a, x) => a + x.fines_paid_today, 0);
  const loans = s.members.reduce((a, x) => a + x.loans_paid_today, 0);
  const owers = active
    .map((x) => ({ name: x.name, amount: Math.max(0, x.owing_before + x.due_today - x.paid_today) }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const lines: string[] = [fill(m.head, { group: d.group, date: fmtDate(lang, s.meeting.date, { weekday: "long", day: "numeric", month: "long" }) }), ""];
  lines.push(fill(m.collected, { paid: f(paid), due: f(due) }));
  if (marked.length > 0) lines.push(fill(m.present, { n: present, total: active.length }));
  for (const c of s.collectors) {
    const p = c.payouts.find((x) => !x.reversed);
    const name = c.pot_name ? `${c.name} (${c.pot_name})` : c.name;
    const bid = Math.round(Number(c.bid ?? 0));
    lines.push((p ? fill(m.collector, { name, amount: f(p.amount) }) + (p.confirmed ? ` ${m.confirmed}` : "") : fill(m.collectorPending, { name })) + (bid > 0 ? ` (${fill(m.bid, { amount: f(bid) })})` : ""));
  }
  if (fines > 0) lines.push(fill(m.fines, { amount: f(fines) }));
  if (loans > 0) lines.push(fill(m.loans, { amount: f(loans) }));
  if (d.fund && d.fund > 0) lines.push(fill(m.fund, { amount: f(d.fund) }));

  if (owing !== "none") {
    lines.push("");
    if (owers.length === 0) lines.push(m.allPaid);
    else {
      lines.push(m.owingTitle);
      for (const o of owers) lines.push(owing === "amounts" ? `- ${o.name}: ${f(o.amount)}` : `- ${o.name}`);
    }
  }
  for (const e of d.events ?? []) {
    lines.push("");
    const when = e.date ? fmtDate(lang, e.date, { weekday: "long", day: "numeric", month: "long" }) : null;
    const title = e.place ? `${e.title}, ${e.place}` : e.title;
    lines.push(when ? fill(m.event, { title, date: when }) : fill(m.eventNoDate, { title }));
    if (e.due > 0) lines.push(fill(m.eventMoney, { title: e.title, paid: f(e.paid), due: f(e.due) }));
    const owers = e.owers.filter((o) => o.amount > 0).sort((a, b) => a.name.localeCompare(b.name));
    if (owing !== "none" && owers.length > 0) {
      lines.push(fill(m.eventOwing, { title: e.title }));
      for (const o of owers) lines.push(owing === "amounts" ? `- ${o.name}: ${f(o.amount)}` : `- ${o.name}`);
    }
  }
  if (d.next) {
    lines.push("");
    const date = fmtDate(lang, d.next.date, { weekday: "long", day: "numeric", month: "long" });
    lines.push(d.next.name ? fill(m.next, { date, name: d.next.name }) : fill(m.nextNoName, { date }));
  }
  if (d.approvedBy?.length) lines.push("", fill(m.approved, { names: d.approvedBy.join(", ") }));
  lines.push("", m.footer);
  return lines.join("\n");
}
