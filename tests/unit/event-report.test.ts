import { describe, expect, it } from "vitest";
import { composeEventMessage, type EventReportInput } from "@/lib/event-report";

const base: EventReportInput = {
  group: "Unity Njangi", currency: "XAF", title: "End-of-year party",
  eventDate: "2026-12-27", place: "Mama Rose hall", note: "Bring your children.", dueDate: "2026-12-20",
  closed: false, balanceTo: null, due: 100000, collected: 70000, handedOver: 0, handedTo: null, spent: 0, movedToFund: 0,
  lines: [], gifts: [{ name: "Ma Grace", description: "2 crates of drinks" }],
  owers: [{ name: "Peter", amount: 5000 }, { name: "Agnes", amount: 25000 }, { name: "Mary", amount: 0 }],
};

describe("event message for WhatsApp", () => {
  it("before closing: details, money collected and who still has to pay", () => {
    const t = composeEventMessage("en", base);
    expect(t).toContain("*Unity Njangi*: End-of-year party");
    expect(t).toContain("When: Sunday 27 December");
    expect(t).toContain("Where: Mama Rose hall");
    expect(t).toContain("Bring your children.");
    expect(t).toContain("Collected: 70,000 FCFA of 100,000 FCFA");
    expect(t).toContain("Still to pay:\n- Agnes: 25,000 FCFA\n- Peter: 5,000 FCFA");
    expect(t).not.toContain("Mary");
    expect(t).toContain("Brought in kind:\n- Ma Grace: 2 crates of drinks");
    expect(composeEventMessage("en", base, false)).toContain("Still to pay:\n- Agnes\n- Peter");
  });

  it("after closing: the spending report, the balance and where it went", () => {
    const t = composeEventMessage("en", {
      ...base, closed: true, balanceTo: "fund", collected: 100000, spent: 70000, movedToFund: 30000,
      lines: [{ label: "Drinks", amount: 35000 }, { label: "Hall", amount: 20000 }, { label: "Transport", amount: 15000 }],
    });
    expect(t).toContain("Spending report:\n- Drinks: 35,000 FCFA\n- Hall: 20,000 FCFA\n- Transport: 15,000 FCFA\nTotal spent: 70,000 FCFA");
    expect(t).toContain("Balance left: 30,000 FCFA\nIt goes back to the savings fund.");
    expect(t).not.toContain("Still to pay");
  });

  it("a balance kept for the next event, in French", () => {
    const t = composeEventMessage("fr", { ...base, closed: true, balanceTo: "carry", collected: 50000, spent: 40000, lines: [{ label: "Boissons", amount: 40000 }] });
    expect(t).toContain("Reste : 10");
    expect(t).toContain("Il est gardé pour le prochain événement.");
  });
});
