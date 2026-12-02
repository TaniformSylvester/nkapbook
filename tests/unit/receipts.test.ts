import { describe, expect, it } from "vitest";
import type { SnapMember } from "@/lib/offline/types";
import { composeReceipt, hasReceipt, receiptFrom } from "@/lib/receipts";

const mary: SnapMember = {
  id: "m", name: "Mary Ndi", hands: 2, status: "active", due_today: 10000, paid_today: 10000, owing_before: 2000, attendance: "present",
  payments: [
    { id: "p1", amount: 8000, method: "mtn_momo", momo_ref: "MP261206.1770", at: "x", reversed: false },
    { id: "p2", amount: 5000, method: "cash", momo_ref: null, at: "x", reversed: true },
    { id: "p3", amount: 2000, method: "cash", momo_ref: null, at: "x", reversed: false },
  ],
  fines_paid_today: 500, loans_paid_today: 20000, fines: [], loans: [],
};

describe("WhatsApp receipts", () => {
  it("lists what the member paid today (not cancelled payments), the total and what's still owed", () => {
    const r = receiptFrom(mary, 0);
    const t = composeReceipt("en", { name: mary.name, group: "Unity Njangi", date: "2026-12-06", currency: "XAF", ...r, url: "https://nkapbook.com/m/abc" });
    expect(t).toBe([
      "Hello Mary, Unity Njangi received from you on Sunday 6 December:",
      "- Contribution: 8,000 FCFA (MTN MoMo MP261206.1770)",
      "- Contribution: 2,000 FCFA (Cash)",
      "- Fines: 500 FCFA",
      "- Loan repayment: 20,000 FCFA",
      "Total: 30,500 FCFA",
      "",
      "You still owe 2,000 FCFA in contributions.",
      "Your record: https://nkapbook.com/m/abc",
      "",
      "Recorded on NkapBook · nkapbook.com",
    ].join("\n"));
  });

  it("thanks the member when they are up to date, and mentions money handed to the collector", () => {
    const r = receiptFrom({ ...mary, owing_before: 0, payments: [mary.payments[0]!, mary.payments[2]!], fines_paid_today: 0, loans_paid_today: 0 }, 85000);
    const t = composeReceipt("pcm", { name: mary.name, group: "Unity Njangi", date: "2026-12-06", currency: "XAF", ...r });
    expect(t).toContain("We give you today: 85,000 FCFA.");
    expect(t).toContain("Your contribution dey correct. Thank you!");
    expect(t).not.toContain("http");
  });

  it("no receipt for someone who neither paid nor collected", () => {
    expect(hasReceipt(receiptFrom({ ...mary, payments: [], fines_paid_today: 0, loans_paid_today: 0 }, 0))).toBe(false);
  });
});
