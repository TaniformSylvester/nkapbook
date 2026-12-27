// Compares the bank payments members reported with the deposits an official saw in the group's account.
// It only suggests: an official always taps to match. A slip or its photo is never proof by itself.

export type Deposit = { id: string; amount: number; deposited_on: string; reference: string | null; depositor: string | null };
export type BankClaim = { id: string; amount: number; reference: string; paid_on: string | null; claimed_at: string; code: number | null };

/** sure: same amount, and the slip number or member code agrees. maybe: only the amount and date agree. */
export type Match = { deposit: Deposit; how: "sure" | "maybe" };
export type Check = { matches: Match[]; /** the slip number is in the bank, but for another amount */ otherAmount: Deposit | null; /** days between the slip date and the day it was sent, when old */ oldDays: number | null };

export const OLD_SLIP_DAYS = 14;
const NEAR_DAYS = 5;

export const payCode = (n: number) => `NK-${String(n).padStart(2, "0")}`;

/** "00123-A" and "123a" are the same slip number. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^0+/, "");
const sameRef = (a: string | null, b: string) => Boolean(a && norm(a) && norm(a) === norm(b));

/** Is the member's code written in the deposit's text? NK-07, NK07, nk 7; not NK-071. */
export function hasCode(text: string | null, n: number | null): boolean {
  return n !== null && new RegExp(String.raw`(?<![a-z0-9])nk[\s\-.]*0*${n}(?!\d)`, "i").test(text ?? "");
}

const days = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);

/** The deposit's own text points at this claim: its slip number or the member's code. */
const pointsTo = (d: Deposit, c: BankClaim) => sameRef(d.reference, c.reference) || hasCode(d.depositor, c.code);

/** A deposit that points to someone else is never offered here, or a made-up slip could borrow another member's money. */
export function checkClaim(c: BankClaim, free: Deposit[], others: BankClaim[], codes: number[]): Check {
  const on = c.paid_on ?? c.claimed_at;
  const matches: Match[] = [];
  let otherAmount: Deposit | null = null;
  for (const d of free) {
    const ref = sameRef(d.reference, c.reference);
    if (d.amount !== c.amount) {
      if (ref) otherAmount = d;
      continue;
    }
    if (ref || hasCode(d.depositor, c.code)) matches.push({ deposit: d, how: "sure" });
    else if (others.some((o) => o.id !== c.id && pointsTo(d, o)) || codes.some((n) => n !== c.code && hasCode(d.depositor, n))) continue;
    else if (Math.abs(days(on, d.deposited_on)) <= NEAR_DAYS) matches.push({ deposit: d, how: "maybe" });
  }
  matches.sort((a, b) => (a.how === b.how ? Math.abs(days(on, a.deposit.deposited_on)) - Math.abs(days(on, b.deposit.deposited_on)) : a.how === "sure" ? -1 : 1));
  // the bank has this very slip for another amount: don't suggest unrelated money for it
  if (otherAmount) matches.splice(0, matches.length, ...matches.filter((m) => m.how === "sure"));
  const old = c.paid_on ? days(c.paid_on, c.claimed_at) : 0;
  return { matches, otherAmount, oldDays: old > OLD_SLIP_DAYS ? old : null };
}

export type PayStatus = "waiting" | "owing" | "clear";
/** Where each member stands: a report still being checked, money still owed, or nothing owing. */
export const payStatus = (owing: number, hasPending: boolean): PayStatus => (hasPending ? "waiting" : owing > 0 ? "owing" : "clear");
