import { describe, expect, it } from "vitest";
import { buildPlan, daysBefore, ITEMS, planBudget, TEMPLATES } from "@/lib/event-templates";

describe("event plan templates", () => {
  it("a party for 50 guests: quantities follow the number of guests", () => {
    const { items } = buildPlan("party", 50, "en", { beer: 9000, food: 1500 }, "2026-12-27");
    const q = Object.fromEntries(items.map((i) => [i.item_key, i.quantity]));
    expect(q).toMatchObject({ beer: 9, soft: 5, water: 5, food: 50, hall: 1, chairs: 50, tables: 7, tent: 1 });
    expect(items.find((i) => i.item_key === "beer")).toMatchObject({ label: "Beer", unit: "crate of 12", unit_price: 9000, mode: "buy" });
    expect(items.find((i) => i.item_key === "hall")!.unit_price).toBe(0); // no price yet
  });

  it("jobs are dated from the event date, and undated without one", () => {
    const { tasks } = buildPlan("party", 50, "fr", {}, "2026-12-27");
    expect(tasks.find((t) => t.task_key === "hall")).toMatchObject({ label: "Réserver la salle", due_date: "2026-12-06" });
    expect(tasks.find((t) => t.task_key === "return")!.due_date).toBe("2026-12-28");
    expect(buildPlan("party", 50, "en", {}, null).tasks.every((t) => t.due_date === null)).toBe(true);
    expect(daysBefore("2027-01-02", 5)).toBe("2026-12-28");
  });

  it("a funeral delegation has the envelope for the family, handed over rather than bought", () => {
    const { items, tasks } = buildPlan("death", 15, "pcm", {}, "2026-12-20");
    expect(items[0]).toMatchObject({ item_key: "envelope", mode: "handover", quantity: 1 });
    expect(items.find((i) => i.item_key === "seats")!.quantity).toBe(15);
    expect(tasks[0]!.task_key).toBe("collect_fast");
  });

  it("every template uses known items and has labels in all three languages", () => {
    for (const t of Object.values(TEMPLATES)) for (const k of t.items) expect(ITEMS[k], k).toBeDefined();
    for (const lang of ["en", "fr", "pcm"] as const) {
      const { items, tasks } = buildPlan("anniversary", 80, lang, {}, "2027-02-14");
      for (const x of [...items, ...tasks]) expect(x.label.length).toBeGreaterThan(0);
    }
  });

  it("budget: brought items cost nothing, a margin is added, and the share is rounded up", () => {
    const b = planBudget([
      { quantity: 9, unit_price: 9000, mode: "buy" },
      { quantity: 50, unit_price: 1500, mode: "buy" },
      { quantity: 1, unit_price: 0, mode: "buy" },
      { quantity: 5, unit_price: 6000, mode: "buy", brought: true },
    ], 10, 23, "XAF");
    expect(b).toEqual({ subtotal: 156000, margin: 15600, total: 171600, perMember: 7500, unpriced: 1 });
    expect(planBudget([{ quantity: 1, unit_price: 1000, mode: "buy" }], 0, 3, "THB").perMember).toBe(350);
    expect(planBudget([], 10, 0, "XAF").perMember).toBe(0);
  });
});
