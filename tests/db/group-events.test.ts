import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let anne: string;
let ben: string;
let ev: string;
let token: string;

type Summary = { due: number; collected: number; handed_over: number; spent: number; moved_to_fund: number; balance: number };
const summary = async () => (await db.user(pres).q<Summary>(`select due, collected, handed_over, spent, moved_to_fund, balance from public.event_summary where event_id = $1`, [ev]))[0]!;
const accounts = async () => (await db.user(pres).q<{ fund_balance: number; social_balance: number }>(`select fund_balance, social_balance from public.group_accounts where group_id = $1`, [gid]))[0]!;
const pay = (member: string, amount: number) => db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([{ type: "event_payment", id: randomUUID(), event_id: ev, member_id: member, amount, method: "cash" }])]);

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Events', null, 'en', 'monthly', 1::smallint, 10000, null, 'Pa') as id`))[0]!.id;
  anne = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Anne') returning id`, [gid]))[0]!.id;
  ben = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Ben') returning id`, [gid]))[0]!.id;
  ev = randomUUID();
  await db.user(pres).commit(
    `select public.create_event($1, $2, 'End-of-year party', 'party', 5000, '2026-12-20', null, $3::jsonb, '2026-12-27', 'Mama Rose hall', 'Bring your children')`,
    [ev, gid, JSON.stringify([{ member_id: anne, amount: 5000 }, { member_id: ben, amount: 5000 }])],
  );
  token = (await db.user(pres).commit<{ t: string }>(`select public.reset_member_link($1) t`, [anne]))[0]!.t;
});
afterAll(async () => db?.end());

describe("group events", () => {
  it("keeps the date, place and note", async () => {
    const r = await db.user(pres).q(`select kind, event_date::text, place, note from public.social_events where id = $1`, [ev]);
    expect(r[0]).toEqual({ kind: "party", event_date: "2026-12-27", place: "Mama Rose hall", note: "Bring your children" });
  });

  it("an event without a collection is allowed", async () => {
    await db.user(pres).q(`select public.create_event($1, $2, 'Visit to Pa Joe', 'visit', 0, null, null, '[]'::jsonb)`, [randomUUID(), gid]);
  });

  it("spending lines come off the balance and out of the social account", async () => {
    await pay(anne, 5000);
    await pay(ben, 5000);
    const drinks = randomUUID();
    await db.user(pres).commit(`select public.add_event_expense($1, $2, 'Drinks', 3500, 'cash')`, [drinks, ev]);
    await db.user(pres).commit(`select public.add_event_expense($1, $2, 'Hall', 2000, 'cash', $3)`, [randomUUID(), ev, `${gid}/${ev}/hall.jpg`]);
    expect(await summary()).toMatchObject({ due: 10000, collected: 10000, spent: 5500, balance: 4500 });
    expect((await accounts()).social_balance).toBe(4500);
    // A wrong line is corrected with a reversing entry.
    await db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([{ type: "reverse", id: randomUUID(), group_id: gid, reverses: drinks, reason: "typed wrong" }])]);
    await db.user(pres).commit(`select public.add_event_expense($1, $2, 'Drinks', 3000, 'cash')`, [randomUUID(), ev]);
    expect(await summary()).toMatchObject({ spent: 5000, balance: 5000 });
  });

  it("only the group's officials record spending, and receipts must be in the event's folder", async () => {
    await expect(db.user(outsider).q(`select public.add_event_expense($1, $2, 'Taxi', 100, 'cash')`, [randomUUID(), ev])).rejects.toThrow(/not allowed/);
    await expect(db.user(pres).q(`select public.add_event_expense($1, $2, 'Taxi', 100, 'cash', 'other/place.jpg')`, [randomUUID(), ev])).rejects.toThrow(/receipt/);
    await expect(db.user(pres).q(`select public.add_event_expense($1, $2, '  ', 100, 'cash')`, [randomUUID(), ev])).rejects.toThrow();
  });

  it("gifts in kind are recorded but never counted as money", async () => {
    await db.user(pres).commit(`insert into public.event_gifts (group_id, event_id, member_id, description, created_by) values ($1, $2, $3, '2 crates of drinks', $4)`, [gid, ev, anne, pres]);
    expect((await summary()).balance).toBe(5000);
    await expect(db.user(outsider).q(`insert into public.event_gifts (group_id, event_id, member_id, description) values ($1, $2, $3, 'x')`, [gid, ev, anne])).rejects.toThrow();
  });

  it("absence at the event is fined once, from the group's absence rule", async () => {
    await db.user(pres).commit(`insert into public.fine_rules (group_id, type, label, amount) values ($1, 'absence', 'Absent', 1000)`, [gid]);
    await db.user(pres).commit(`select public.set_event_attendance($1, $2, 'present')`, [ev, anne]);
    await db.user(pres).commit(`select public.set_event_attendance($1, $2, 'absent')`, [ev, ben]);
    expect((await db.user(pres).commit<{ n: number }>(`select public.apply_event_fines($1) n`, [ev]))[0]!.n).toBe(1);
    expect((await db.user(pres).commit<{ n: number }>(`select public.apply_event_fines($1) n`, [ev]))[0]!.n).toBe(0);
    const f = await db.user(pres).q<{ member_id: string; fines_owing: number }>(`select member_id, fines_owing from public.member_balances where group_id = $1 and fines_owing > 0`, [gid]);
    expect(f).toEqual([{ member_id: ben, fines_owing: 1000 }]);
  });

  it("closing moves the balance to the savings fund; reopening undoes it", async () => {
    const before = await accounts();
    expect((await db.user(pres).commit<{ b: number }>(`select public.close_event($1, 'fund') b`, [ev]))[0]!.b).toBe(5000);
    expect(await summary()).toMatchObject({ spent: 5000, moved_to_fund: 5000, balance: 0 });
    const after = await accounts();
    expect(after.fund_balance - before.fund_balance).toBe(5000);
    expect(after.social_balance).toBe(0);
    await expect(db.user(pres).q(`select public.add_event_expense($1, $2, 'Late taxi', 100, 'cash')`, [randomUUID(), ev])).rejects.toThrow(/closed/);

    await db.user(pres).commit(`select public.reopen_event($1)`, [ev]);
    expect(await summary()).toMatchObject({ spent: 5000, moved_to_fund: 0, balance: 5000 });
    expect((await accounts()).fund_balance).toBe(before.fund_balance);
    await expect(db.user(outsider).q(`select public.close_event($1, 'carry')`, [ev])).rejects.toThrow(/not allowed/);
    await db.user(pres).commit(`select public.close_event($1, 'carry')`, [ev]);
    expect((await accounts()).social_balance).toBe(5000);
  });

  it("the member's link shows the event, what they owe and the spending report", async () => {
    type E = { title: string; my_due: number; my_paid: number; my_gifts: string[]; attendance: string; report: { spent: number; balance: number; lines: { label: string; amount: number; receipt: string | null }[]; gifts: unknown[] } | null };
    const list = (await db.as<{ v: E[] }>({ role: "service_role" }, `select public.member_events($1) v`, [token]))[0]!.v;
    const party = list.find((e) => e.title === "End-of-year party")!;
    expect(party).toMatchObject({ my_due: 5000, my_paid: 5000, my_gifts: ["2 crates of drinks"], attendance: "present" });
    expect(party.report!.lines.map((l) => [l.label, l.amount])).toEqual([["Hall", 2000], ["Drinks", 3000]]);
    expect(party.report!.lines[0]!.receipt).toBe(`${gid}/${ev}/hall.jpg`);
    expect(list.find((e) => e.title === "Visit to Pa Joe")).toBeUndefined(); // rolled back above
    await expect(db.as({ role: "authenticated", userId: pres }, `select public.member_events($1)`, [token])).rejects.toThrow();
  });

  it("receipt photos are readable only by the group's officials", async () => {
    await db.admin(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${gid}/${ev}/hall.jpg`]);
    expect(await db.user(pres).q(`select name from storage.objects where bucket_id = 'receipts'`)).toHaveLength(1);
    expect(await db.user(outsider).q(`select name from storage.objects where bucket_id = 'receipts'`)).toHaveLength(0);
    await expect(db.user(outsider).q(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${gid}/${ev}/x.jpg`])).rejects.toThrow();
    await db.user(pres).q(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${gid}/${ev}/y.jpg`]);
  });
});
