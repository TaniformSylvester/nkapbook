// End-of-year share-out of the savings fund.
//
// Fund value = cash in the fund + money still owed on loans from the fund.
// Each member gets back their savings (since the last share-out) plus a share of the profit
// (loan interest, fines paid into the fund, anything else): in proportion to their savings,
// or the same for everybody who saved. A loan still owed is taken from the borrower's share.
// Amounts are whole numbers and add up exactly to the fund value.

export type ShareMethod = "savings" | "equal";
export const SHARE_METHODS: ShareMethod[] = ["savings", "equal"];

export type Saver = { member_id: string; name: string; savings: number };
export type OpenLoan = { loan_id: string; member_id: string; name: string; balance: number };

export type ShareRow = {
  member_id: string;
  name: string;
  savings: number;
  profit: number;
  share: number; // savings + profit
  loans: { loan_id: string; amount: number }[]; // taken from the share
  loanTaken: number;
  handOver: number; // share - loanTaken
};

export type Shareout = {
  method: ShareMethod;
  cash: number;
  loansOut: number;
  value: number;
  savings: number;
  profit: number;
  rows: ShareRow[];
  /** Loans bigger than the borrower's share, or owed by someone with no savings: collect them first. */
  unpaid: { name: string; amount: number }[];
  /** Total of the "hand over" column: equals the cash when nothing is left unpaid. */
  handOver: number;
};

/** Splits `total` in proportion to `weights`, in whole numbers that add up exactly (largest remainder). */
export function apportion(total: number, weights: number[], tiebreak: string[] = []): number[] {
  const sum = weights.reduce((a, w) => a + w, 0);
  if (total === 0 || sum <= 0) return weights.map(() => 0);
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const exact = weights.map((w) => (abs * w) / sum);
  const base = exact.map(Math.floor);
  let left = abs - base.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || (tiebreak[a.i] ?? "").localeCompare(tiebreak[b.i] ?? "") || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    base[i]! += 1;
    left -= 1;
  }
  return base.map((x) => sign * x);
}

export function computeShareout(input: { savers: Saver[]; loans: OpenLoan[]; cash: number; method: ShareMethod }): Shareout {
  const savers = input.savers.filter((s) => s.savings > 0).sort((a, b) => a.name.localeCompare(b.name));
  const loans = input.loans.filter((l) => l.balance > 0);
  const loansOut = loans.reduce((a, l) => a + l.balance, 0);
  const value = input.cash + loansOut;
  const savings = savers.reduce((a, s) => a + s.savings, 0);
  const profit = value - savings;
  const names = savers.map((s) => s.name);

  // Equal split only makes sense for a gain; a loss is always shared in proportion to savings.
  const method: ShareMethod = input.method === "equal" && profit >= 0 ? "equal" : "savings";
  const profits = method === "equal" ? apportion(profit, savers.map(() => 1), names) : apportion(profit, savers.map((s) => s.savings), names);

  const rows: ShareRow[] = savers.map((s, i) => {
    const share = Math.max(0, s.savings + profits[i]!);
    let room = share;
    const taken: { loan_id: string; amount: number }[] = [];
    for (const l of loans.filter((x) => x.member_id === s.member_id)) {
      const amount = Math.min(room, l.balance);
      if (amount > 0) taken.push({ loan_id: l.loan_id, amount });
      room -= amount;
    }
    const loanTaken = taken.reduce((a, x) => a + x.amount, 0);
    return { member_id: s.member_id, name: s.name, savings: s.savings, profit: share - s.savings, share, loans: taken, loanTaken, handOver: share - loanTaken };
  });

  const covered = new Map<string, number>();
  for (const r of rows) for (const x of r.loans) covered.set(x.loan_id, (covered.get(x.loan_id) ?? 0) + x.amount);
  const owed = new Map<string, { name: string; amount: number }>();
  for (const l of loans) {
    const left = l.balance - (covered.get(l.loan_id) ?? 0);
    if (left > 0) owed.set(l.member_id, { name: l.name, amount: (owed.get(l.member_id)?.amount ?? 0) + left });
  }
  const unpaid = [...owed.values()].sort((a, b) => a.name.localeCompare(b.name));

  return { method, cash: input.cash, loansOut, value, savings, profit, rows, unpaid, handOver: rows.reduce((a, r) => a + r.handOver, 0) };
}

/** The share-out list for the group's WhatsApp. */
export function shareoutText(
  m: { head: string; value: string; method: string; how: Record<ShareMethod, string>; line: string; loanLine: string; footer: string },
  fill: (s: string, v: Record<string, string | number>) => string,
  d: { group: string; date: string; money: (n: number) => string; s: Shareout },
): string {
  const lines = [
    fill(m.head, { group: d.group, date: d.date }),
    "",
    fill(m.value, { value: d.money(d.s.value), saved: d.money(d.s.savings), profit: d.money(d.s.profit) }),
    fill(m.method, { how: m.how[d.s.method] }),
    "",
    ...d.s.rows.map((r) => (r.loanTaken > 0
      ? fill(m.loanLine, { name: r.name, amount: d.money(r.handOver), loan: d.money(r.loanTaken) })
      : fill(m.line, { name: r.name, amount: d.money(r.handOver) }))),
    "",
    m.footer,
  ];
  return lines.join("\n");
}
