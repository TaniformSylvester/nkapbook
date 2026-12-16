// The WhatsApp message for a group event: before it closes, the details and who still has to pay;
// once closed, the spending report (collected − handed over − spent = balance, and where the balance went).
import { fill, getDict, type Lang } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

export type EventReportInput = {
  group: string;
  currency: string;
  title: string;
  eventDate?: string | null;
  place?: string | null;
  note?: string | null;
  dueDate?: string | null;
  closed: boolean;
  balanceTo?: "fund" | "carry" | null;
  due: number;
  collected: number;
  handedOver: number;
  handedTo?: string | null;
  spent: number;
  movedToFund: number;
  lines: { label: string; amount: number }[];
  gifts: { name: string; description: string }[];
  owers: { name: string; amount: number }[];
  /** from the event plan, shown while the event is open */
  budget?: number;
  perMember?: number;
};

export function composeEventMessage(lang: Lang, d: EventReportInput, showAmounts = true): string {
  const m = getDict(lang).events.msg;
  const f = (n: number) => formatMoney(n, lang, d.currency);
  const long = (iso: string) => fmtDate(lang, iso, { weekday: "long", day: "numeric", month: "long" });
  const out: string[] = [fill(m.head, { group: d.group, title: d.title })];
  if (d.eventDate) out.push(fill(m.when, { date: long(d.eventDate) }));
  if (d.place) out.push(fill(m.where, { place: d.place }));
  if (d.note) out.push(d.note);

  out.push("");
  if (!d.closed && d.budget) out.push(fill(m.budget, { amount: f(d.budget) }));
  if (!d.closed && d.perMember) out.push(fill(m.share, { amount: f(d.perMember) }));
  if (d.due > 0 || d.collected > 0) out.push(fill(m.collected, { paid: f(d.collected), due: f(d.due) }));
  if (!d.closed && d.due > 0 && d.dueDate) out.push(fill(m.payBy, { date: long(d.dueDate) }));
  if (d.handedOver > 0 && d.handedTo) out.push(fill(m.handed, { name: d.handedTo, amount: f(d.handedOver) }));
  if (d.lines.length > 0) {
    out.push("");
    out.push(d.closed ? m.report : m.soFar);
    for (const l of d.lines) out.push(fill(m.line, { label: l.label, amount: f(l.amount) }));
    out.push(fill(m.spent, { amount: f(d.spent) }));
  }
  const left = d.collected - d.handedOver - d.spent;
  if (d.lines.length > 0 || d.handedOver > 0 || d.closed) {
    if (left < 0) out.push(fill(m.overspent, { amount: f(-left) }));
    else out.push(fill(m.balance, { amount: f(left) }));
    if (d.closed && left > 0) out.push(d.balanceTo === "fund" || d.movedToFund > 0 ? m.toFund : m.carry);
  }
  if (!d.closed) {
    const owers = [...d.owers].filter((o) => o.amount > 0).sort((a, b) => a.name.localeCompare(b.name));
    if (owers.length > 0) {
      out.push("");
      out.push(m.owingTitle);
      for (const o of owers) out.push(showAmounts ? `- ${o.name}: ${f(o.amount)}` : `- ${o.name}`);
    }
  }
  if (d.gifts.length > 0) {
    out.push("");
    out.push(m.gifts);
    for (const g of d.gifts) out.push(fill(m.gift, { name: g.name, what: g.description }));
  }
  out.push("");
  out.push(m.footer);
  return out.join("\n");
}
