import { describe, expect, it } from "vitest";
import type { Snapshot, SnapMember } from "@/lib/offline/types";
import { composeSummary } from "@/lib/summary";

const mem = (name: string, o: Partial<SnapMember> = {}): SnapMember => ({
  id: name, name, hands: 1, status: "active", due_today: 5000, paid_today: 5000, owing_before: 0, attendance: "present",
  payments: [], fines_paid_today: 0, loans_paid_today: 0, fines: [], loans: [], ...o,
});
const snap = (members: SnapMember[], o: Partial<Snapshot> = {}): Snapshot => ({
  fetched_at: "2026-12-06T18:00:00Z",
  meeting: { id: "m", group_id: "g", date: "2026-12-06", status: "closed", minutes: null, cycle_id: "c" },
  group: { id: "g", name: "Unity Njangi", language: "en", contribution_per_hand: 5000, collectors_per_meeting: 1 },
  collectors: [{ slot_id: "s", position: 1, hand_no: 1, member_id: "Mary Ndi", name: "Mary Ndi", payouts: [{ id: "p", amount: 15000, method: "cash", reversed: false, confirmed: true }] }],
  members, entry_ids: [], ...o,
});
const members = [
  mem("Mary Ndi"),
  mem("Peter Mbah", { paid_today: 2000, attendance: "late", fines_paid_today: 500 }),
  mem("Agnes Bih", { paid_today: 0, owing_before: 5000, attendance: "absent", loans_paid_today: 20000 }),
];
const input = { group: "Unity Njangi", currency: "XAF", snapshot: snap(members), fund: 150000, next: { date: "2026-12-13", name: "Grace" } };

describe("meeting summary for WhatsApp", () => {
  it("has the totals, attendance, collector, fines, loans, fund and next meeting", () => {
    const t = composeSummary("en", input, "names");
    expect(t).toContain("*Unity Njangi*: meeting of Sunday 6 December");
    expect(t).toContain("Collected: 7,000 FCFA of 15,000 FCFA");
    expect(t).toContain("Present: 2 of 3");
    expect(t).toContain("Mary Ndi received 15,000 FCFA (confirmed)");
    expect(t).toContain("Fines paid: 500 FCFA");
    expect(t).toContain("Loan repayments: 20,000 FCFA");
    expect(t).toContain("Savings fund: 150,000 FCFA");
    expect(t).toContain("Next meeting: Sunday 13 December. Grace collects.");
    expect(t).toContain("nkapbook.com");
  });

  it("who still owes: names only by default, amounts when chosen, or left out", () => {
    const names = composeSummary("en", input, "names");
    expect(names).toContain("Still owing:\n- Agnes Bih\n- Peter Mbah");
    expect(names).not.toContain("10,000");
    expect(composeSummary("en", input, "amounts")).toContain("- Agnes Bih: 10,000 FCFA\n- Peter Mbah: 3,000 FCFA");
    const none = composeSummary("en", input, "none");
    expect(none).not.toContain("Agnes");
    expect(none).not.toContain("Still owing");
  });

  it("thanks everybody when nobody owes, and skips lines with nothing to say", () => {
    const t = composeSummary("en", { group: "G", currency: "THB", snapshot: snap([mem("A", { attendance: null })], { collectors: [] }) }, "amounts");
    expect(t).toContain("Everybody has paid. Thank you!");
    expect(t).toContain("Collected: ฿5,000 of ฿5,000");
    expect(t).not.toMatch(/Present|Fines|Loan|Savings|Next meeting/);
  });

  it("is written in the chosen language", () => {
    expect(composeSummary("fr", input, "names")).toContain("Prochaine réunion");
    expect(composeSummary("pcm", input, "names")).toContain("Who still dey owe:");
  });
});

describe("meeting summary with several pots", () => {
  it("names the pot next to each collector", () => {
    const t = composeSummary("en", { ...input, snapshot: snap(members, { collectors: [
      { slot_id: "s1", position: 1, hand_no: 1, member_id: "Mary Ndi", name: "Mary Ndi", payouts: [], pot_id: null, pot_name: null },
      { slot_id: "s2", position: 1, hand_no: 1, member_id: "Peter Mbah", name: "Peter Mbah", payouts: [], pot_id: "p", pot_name: "Big njangi" },
    ] }) }, "none");
    expect(t).toContain("Mary Ndi collects at this meeting");
    expect(t).toContain("Peter Mbah (Big njangi) collects at this meeting");
  });
});

describe("meeting summary with bidding", () => {
  it("shows the winning bid next to the collector", () => {
    const t = composeSummary("en", { ...input, snapshot: snap(members, { collectors: [
      { slot_id: "s1", position: 1, hand_no: 1, member_id: "Mary Ndi", name: "Mary Ndi", payouts: [{ id: "p", amount: 15000, method: "cash", reversed: false, confirmed: false }], bid: 3000 },
    ] }) }, "none");
    expect(t).toContain("Mary Ndi received 15,000 FCFA (bid 3,000 FCFA)");
  });
});

describe("meeting summary with sign-off", () => {
  it("says who approved the records", () => {
    expect(composeSummary("en", { ...input, approvedBy: ["Juicy", "MJ"] }, "none")).toContain("Approved by Juicy, MJ.");
    expect(composeSummary("en", input, "none")).not.toContain("Approved by");
  });
});

describe("open group events in the meeting summary", () => {
  const events = [{ title: "End-of-year party", date: "2026-12-27", place: "Mama Rose hall", due: 10000, paid: 5000, owers: [{ name: "Ben", amount: 5000 }, { name: "Anne", amount: 0 }] }];
  it("shows what's coming and who still has to pay for it", () => {
    const t = composeSummary("en", { ...input, events }, "amounts");
    expect(t).toContain("Coming up: End-of-year party, Mama Rose hall (Sunday 27 December)");
    expect(t).toContain("End-of-year party: 5,000 FCFA of 10,000 FCFA collected");
    expect(t).toContain("Still to pay for End-of-year party:\n- Ben: 5,000 FCFA");
    expect(composeSummary("en", { ...input, events }, "none")).not.toContain("Ben");
  });
});
