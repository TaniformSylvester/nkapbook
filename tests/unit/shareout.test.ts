import { describe, expect, it } from "vitest";
import { apportion, computeShareout } from "@/lib/shareout";

const savers = [
  { member_id: "m", name: "Mary", savings: 30000 },
  { member_id: "j", name: "Joe", savings: 10000 },
  { member_id: "z", name: "Zita", savings: 0 },
];
const loans = [{ loan_id: "L1", member_id: "j", name: "Joe", balance: 11000 }];

describe("apportion", () => {
  it("splits in whole numbers that add up exactly", () => {
    expect(apportion(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(apportion(1000, [30000, 10000])).toEqual([750, 250]);
    const parts = apportion(99_999, [7, 13, 29, 51]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(99_999);
    expect(apportion(0, [1, 2])).toEqual([0, 0]);
  });
});

describe("share-out", () => {
  it("in proportion to savings: savings back plus profit, the loan taken from the borrower's share", () => {
    // 40,000 saved, 10,000 lent at 10% flat (11,000 owed): cash 30,000, value 41,000, profit 1,000
    const s = computeShareout({ savers, loans, cash: 30000, method: "savings" });
    expect([s.value, s.savings, s.profit, s.loansOut]).toEqual([41000, 40000, 1000, 11000]);
    expect(s.rows.map((r) => [r.name, r.savings, r.profit, r.loanTaken, r.handOver])).toEqual([
      ["Joe", 10000, 250, 10250, 0],
      ["Mary", 30000, 750, 0, 30750],
    ]);
    expect(s.unpaid).toEqual([{ name: "Joe", amount: 750 }]);
  });

  it("everything handed over adds up to the cash when every loan is covered", () => {
    const s = computeShareout({ savers, loans: [{ loan_id: "L1", member_id: "j", name: "Joe", balance: 5500 }], cash: 35500, method: "savings" });
    expect(s.unpaid).toEqual([]);
    expect(s.handOver).toBe(s.cash);
    expect(s.rows.reduce((a, r) => a + r.share, 0)).toBe(s.value);
  });

  it("equal profit: everyone who saved gets the same profit", () => {
    const s = computeShareout({ savers, loans: [], cash: 41000, method: "equal" });
    expect(s.rows.map((r) => r.profit)).toEqual([500, 500]);
    expect(s.handOver).toBe(41000);
  });

  it("a loss is shared in proportion to savings, never as an equal split", () => {
    const s = computeShareout({ savers, loans: [], cash: 36000, method: "equal" });
    expect(s.method).toBe("savings");
    expect(s.rows.map((r) => r.share)).toEqual([9000, 27000]);
  });

  it("a loan owed by someone with no savings is listed to collect first", () => {
    const s = computeShareout({ savers, loans: [{ loan_id: "L2", member_id: "z", name: "Zita", balance: 2000 }], cash: 38000, method: "savings" });
    expect(s.unpaid).toEqual([{ name: "Zita", amount: 2000 }]);
    expect(s.rows).toHaveLength(2);
  });
});
