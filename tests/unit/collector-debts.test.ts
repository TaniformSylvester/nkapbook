import { describe, expect, it } from "vitest";
import { allocateDeductions, applyOps, collectorDebts, deductByDefault } from "@/lib/offline/apply";
import type { QueuedOp, Snapshot, SnapMember } from "@/lib/offline/types";

const mary: SnapMember = {
  id: "mary", name: "Mary", hands: 1, status: "active", due_today: 5000, paid_today: 0, owing_before: 2500, attendance: "present",
  payments: [], fines_paid_today: 0, loans_paid_today: 0,
  fines: [{ id: "f1", type: "lateness", balance: 500 }],
  loans: [{ id: "l1", balance: 20000, due_date: "2027-01-01", overdue: false }],
};

describe("what a collector still owes", () => {
  it("lists contributions (with today's), fines and loans; loans ticked only when overdue", () => {
    const d = collectorDebts(mary);
    expect(d.map((x) => [x.key, x.amount])).toEqual([["contribution", 7500], ["fine:f1", 500], ["loan:l1", 20000]]);
    expect(d.map(deductByDefault)).toEqual([true, true, false]);
    expect(collectorDebts({ ...mary, loans: [{ id: "l1", balance: 20000, due_date: "2026-01-01", overdue: true }] }).map(deductByDefault)).toEqual([true, true, true]);
    expect(collectorDebts({ ...mary, owing_before: 0, paid_today: 5000, fines: [], loans: [] })).toEqual([]);
  });

  it("takes the chosen debts from the payout, never more than the payout", () => {
    const d = collectorDebts(mary);
    const chosen = new Set(["contribution", "fine:f1"]);
    expect(allocateDeductions(d, chosen, 85000).map((x) => [x.debt.key, x.amount])).toEqual([["contribution", 7500], ["fine:f1", 500]]);
    expect(allocateDeductions(d, chosen, 7700).map((x) => [x.debt.key, x.amount])).toEqual([["contribution", 7500], ["fine:f1", 200]]);
    expect(allocateDeductions(d, new Set(), 85000)).toEqual([]);
  });

  it("once recorded (even offline), the collector no longer shows as owing", () => {
    const snap: Snapshot = {
      fetched_at: "x", meeting: { id: "m", group_id: "g", date: "2026-12-06", status: "open", minutes: null, cycle_id: "c" },
      group: { id: "g", name: "G", language: "en", contribution_per_hand: 5000, collectors_per_meeting: 1 },
      collectors: [{ slot_id: "s", position: 1, hand_no: 1, member_id: "mary", name: "Mary", payouts: [] }],
      members: [mary], entry_ids: [],
    };
    const at = "2026-12-06T16:00:00Z";
    const ops: QueuedOp[] = [
      { type: "payment", id: "p1", meeting_id: "m", member_id: "mary", amount: 7500, method: "other", at },
      { type: "fine_payment", id: "p2", meeting_id: "m", fine_id: "f1", amount: 500, method: "other", at },
      { type: "payout", id: "p3", meeting_id: "m", slot_id: "s", amount: 85000, method: "cash", at },
    ];
    const v = applyOps(snap, ops);
    const left = collectorDebts(v.members[0]!);
    expect(left.map((x) => x.key)).toEqual(["loan:l1"]);
    expect(v.collectors[0]!.payouts).toHaveLength(1);
  });
});
