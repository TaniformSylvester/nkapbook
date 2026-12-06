import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let payout: string;
let token: string;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Witness', null, 'en', 'monthly', 1::smallint, 10000, null, 'Pa') as id`))[0]!.id;
  const anne = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Anne') returning id`, [gid]))[0]!.id;
  const order = (await db.user(pres).q<{ id: string }>(`select id from public.members where group_id = $1 order by name`, [gid])).map((x) => ({ member_id: x.id, hand_no: 1 }));
  const c = (await db.user(pres).commit<{ id: string }>(`select public.create_cycle($1, 'manual', '2026-12-06', $2::jsonb) id`, [gid, JSON.stringify(order)]))[0]!.id;
  await db.user(pres).commit(`select public.start_cycle($1)`, [c]);
  const mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [gid]))[0]!.id;
  const slot = (await db.user(pres).q<{ id: string }>(`select id from public.cycle_slots where meeting_id = $1`, [mid]))[0]!.id;
  payout = randomUUID();
  await db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([{ type: "payout", id: payout, meeting_id: mid, slot_id: slot, amount: 20000, method: "cash", at: new Date().toISOString() }])]);
  token = (await db.user(pres).commit<{ t: string }>(`select public.reset_member_link($1) t`, [anne]))[0]!.t;
});
afterAll(async () => db?.end());

describe("payout witnessed at the meeting", () => {
  it("only the group's officials can witness a payout", async () => {
    await expect(db.user(outsider).q(`select public.witness_payout($1)`, [payout])).rejects.toThrow(/not allowed/);
  });

  it("an official marks it received in person; the record keeps who witnessed it", async () => {
    await db.user(pres).commit(`select public.witness_payout($1)`, [payout]);
    const r = await db.user(pres).q<{ via: string; witnessed_by: string }>(`select via, witnessed_by from public.payout_confirmations where payout_entry_id = $1`, [payout]);
    expect(r[0]).toEqual({ via: "witnessed", witnessed_by: pres });
  });

  it("the member's link shows it as confirmed in person", async () => {
    const v = (await db.as<{ v: { payouts: { confirmed_via: string }[] } }>({ role: "service_role" }, `select public.member_view($1, '10.2.2.2') v`, [token], true))[0]!.v;
    expect(v.payouts[0]!.confirmed_via).toBe("witnessed");
  });

  it("nobody can edit a confirmation afterwards", async () => {
    await expect(db.admin(`update public.payout_confirmations set via = 'member_link', witnessed_by = null where payout_entry_id = $1`, [payout])).rejects.toThrow();
  });
});
