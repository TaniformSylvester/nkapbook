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
let other: string;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Plans', null, 'en', 'monthly', 1::smallint, 10000, null, 'Pa') as id`))[0]!.id;
  anne = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Anne') returning id`, [gid]))[0]!.id;
  ben = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Ben') returning id`, [gid]))[0]!.id;
  ev = randomUUID();
  other = randomUUID();
  await db.user(pres).commit(`select public.create_event($1, $2, 'Party', 'party', 0, null, null, '[]'::jsonb, '2026-12-27', 'Hall', null)`, [ev, gid]);
  await db.user(pres).commit(`select public.create_event($1, $2, 'Other', 'other', 0, null, null, '[]'::jsonb)`, [other, gid]);
});
afterAll(async () => db?.end());

describe("event planner", () => {
  it("officials keep the group's prices, outsiders can't see or change them", async () => {
    await db.user(pres).commit(`insert into public.group_prices (group_id, item_key, unit_price, updated_by) values ($1, 'beer', 9000, $2)
      on conflict (group_id, item_key) do update set unit_price = excluded.unit_price`, [gid, pres]);
    await db.user(pres).commit(`insert into public.group_prices (group_id, item_key, unit_price, updated_by) values ($1, 'beer', 9500, $2)
      on conflict (group_id, item_key) do update set unit_price = excluded.unit_price`, [gid, pres]);
    expect(await db.user(pres).q(`select unit_price from public.group_prices where group_id = $1`, [gid])).toEqual([{ unit_price: 9500 }]);
    expect(await db.user(outsider).q(`select * from public.group_prices where group_id = $1`, [gid])).toEqual([]);
    await expect(db.user(outsider).q(`insert into public.group_prices (group_id, item_key, unit_price) values ($1, 'food', 1)`, [gid])).rejects.toThrow();
  });

  it("plan items and jobs: officials only", async () => {
    await db.user(pres).commit(`update public.social_events set guests = 40 where id = $1`, [ev]);
    await db.user(pres).commit(`insert into public.event_plan_items (group_id, event_id, item_key, label, unit, quantity, unit_price) values ($1, $2, 'beer', 'Beer', 'crate', 7, 9500)`, [gid, ev]);
    await db.user(pres).commit(`insert into public.event_tasks (group_id, event_id, task_key, label, due_date) values ($1, $2, 'hall', 'Book the hall', '2026-12-06')`, [gid, ev]);
    await expect(db.user(outsider).q(`insert into public.event_tasks (group_id, event_id, label) values ($1, $2, 'x')`, [gid, ev])).rejects.toThrow();
    expect(await db.user(outsider).q(`select * from public.event_plan_items where event_id = $1`, [ev])).toEqual([]);
  });

  it("a plan item links only to this event's own spending line or gift", async () => {
    const item = (await db.user(pres).q<{ id: string }>(`select id from public.event_plan_items where event_id = $1`, [ev]))[0]!.id;
    const mine = randomUUID();
    const theirs = randomUUID();
    await db.user(pres).commit(`select public.add_event_expense($1, $2, 'Beer', 66500, 'cash')`, [mine, ev]);
    await db.user(pres).commit(`select public.add_event_expense($1, $2, 'Other thing', 100, 'cash')`, [theirs, other]);
    await expect(db.user(pres).q(`update public.event_plan_items set spent_entry_id = $1 where id = $2`, [theirs, item])).rejects.toThrow(/not found/);
    await db.user(pres).commit(`update public.event_plan_items set spent_entry_id = $1 where id = $2`, [mine, item]);
    const gift = (await db.user(pres).commit<{ id: string }>(`insert into public.event_gifts (group_id, event_id, member_id, description) values ($1, $2, $3, 'Chairs') returning id`, [gid, other, anne]))[0]!.id;
    await expect(db.user(pres).q(`update public.event_plan_items set gift_id = $1 where id = $2`, [gift, item])).rejects.toThrow(/not found/);
  });

  it("asking members for their share adds a due once per member", async () => {
    const amounts = JSON.stringify([{ member_id: anne, amount: 5000 }, { member_id: ben, amount: 5000 }]);
    expect((await db.user(pres).commit<{ n: number }>(`select public.add_event_dues($1, $2::jsonb) n`, [ev, amounts]))[0]!.n).toBe(2);
    expect((await db.user(pres).commit<{ n: number }>(`select public.add_event_dues($1, $2::jsonb) n`, [ev, amounts]))[0]!.n).toBe(0);
    expect((await db.user(pres).q<{ due: number }>(`select due from public.event_summary where event_id = $1`, [ev]))[0]!.due).toBe(10000);
    await expect(db.user(outsider).q(`select public.add_event_dues($1, $2::jsonb)`, [ev, amounts])).rejects.toThrow(/not allowed/);
  });
});
