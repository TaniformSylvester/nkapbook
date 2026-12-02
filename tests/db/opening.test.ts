import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
const m: Record<string, string> = {};

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(
    `select public.create_group('Notebook Njangi', 'Kumba', 'en', 'monthly', 1::smallint, 10000, null, 'Pa') as id`))[0]!.id;
  for (const n of ["Ann", "Ben", "Cho"]) {
    m[n] = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, $2) returning id`, [gid, n]))[0]!.id;
  }
});
afterAll(async () => db?.end());

const data = () => ({
  members: [
    { member_id: m.Ann, owing: 5000, fines: 1000, savings: 20000 },
    { member_id: m.Ben, savings: 30000, loan: 15000, loan_due: "2099-03-01" },
    { member_id: m.Cho, owing: 0, savings: 0 },
  ],
  fund_cash: 40000,
});

describe("opening balances from the notebook", () => {
  it("only the group's officials can enter them", async () => {
    await expect(db.user(outsider).q(`select public.record_opening_balances($1, $2::jsonb)`, [gid, JSON.stringify(data())])).rejects.toThrow(/not allowed/);
  });

  it("refuses members of another group, and negative amounts", async () => {
    const other = (await db.user(outsider).commit<{ id: string }>(`select public.create_group('Other', null, 'en', 'monthly', 1::smallint, 1000, null, 'O') as id`))[0]!.id;
    const stranger = (await db.user(outsider).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'X') returning id`, [other]))[0]!.id;
    await expect(db.user(pres).q(`select public.record_opening_balances($1, $2::jsonb)`, [gid, JSON.stringify({ members: [{ member_id: stranger, owing: 1 }] })])).rejects.toThrow(/not in this group/);
    await expect(db.user(pres).q(`select public.record_opening_balances($1, $2::jsonb)`, [gid, JSON.stringify({ members: [{ member_id: m.Ann, owing: -5 }] })])).rejects.toThrow(/negative/);
  });

  it("records what is owed, savings and running loans; the fund matches the cash in the box", async () => {
    const r = await db.user(pres).commit<{ r: { status: string } }>(`select public.record_opening_balances($1, $2::jsonb) r`, [gid, JSON.stringify(data())]);
    expect(r[0]!.r.status).toBe("ok");
    const b = await db.user(pres).q<{ name: string; contribution_owing: string; fines_owing: string; loans_owing: string; savings: string }>(
      `select name, contribution_owing, fines_owing, loans_owing, savings from public.member_balances where group_id = $1 order by name`, [gid]);
    expect(b.filter((x) => x.name !== "Pa").map((x) => [x.name, +x.contribution_owing, +x.fines_owing, +x.loans_owing, +x.savings])).toEqual([
      ["Ann", 5000, 1000, 0, 20000],
      ["Ben", 0, 0, 15000, 30000],
      ["Cho", 0, 0, 0, 0],
    ]);
    const fund = await db.user(pres).q<{ b: string }>(`select fund_balance b from public.group_accounts where group_id = $1`, [gid]);
    expect(+fund[0]!.b).toBe(40000); // 50,000 saved - 15,000 lent = 35,000, + 5,000 already in the box (profit)
    const notes = await db.user(pres).q<{ n: string }>(`select count(*) n from public.ledger_entries where group_id = $1 and note like 'Opening balance%'`, [gid]);
    expect(+notes[0]!.n).toBe(6); // Ann: owed, fine, savings; Ben: savings, loan; fund difference
  });

  it("only once", async () => {
    await expect(db.user(pres).q(`select public.record_opening_balances($1, $2::jsonb)`, [gid, JSON.stringify(data())])).rejects.toThrow(/opening_done/);
    await expect(db.user(pres).q(`update public.groups set opening_at = null where id = $1`, [gid])).rejects.toThrow(/record_opening_balances/);
  });

  it("only before the first meeting", async () => {
    const g2 = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Late', null, 'en', 'monthly', 1::smallint, 1000, null, 'Pa') as id`))[0]!.id;
    await db.user(pres).commit(`select public.open_meeting($1, '2026-12-01')`, [g2]);
    await expect(db.user(pres).q(`select public.record_opening_balances($1, '{"members":[]}'::jsonb)`, [g2])).rejects.toThrow(/opening_after_meetings/);
  });

  it("the opening debt shows as owed from before at the first meeting", async () => {
    const mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2099-01-01') id`, [gid]))[0]!.id;
    const s = await db.user(pres).q<{ s: { members: { name: string; owing_before: number }[] } }>(`select public.meeting_snapshot($1) s`, [mid]);
    expect(s[0]!.s.members.find((x) => x.name === "Ann")!.owing_before).toBe(5000);
  });
});

describe("turns collected before NkapBook", () => {
  let g: string;
  let cyc: string;
  beforeAll(async () => {
    g = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Turns', null, 'en', 'weekly', 0::smallint, 1000, null, 'Pa') as id`))[0]!.id;
    for (const n of ["A", "B", "C"]) await db.user(pres).commit(`insert into public.members (group_id, name) values ($1, $2)`, [g, n]);
    const order = (await db.user(pres).q<{ id: string }>(`select id from public.members where group_id = $1 order by name`, [g])).map((x) => x.id);
    cyc = (await db.user(pres).commit<{ id: string }>(`select public.create_cycle($1, 'manual', '2026-10-04', $2::jsonb) id`, [g, JSON.stringify(order.map((id) => ({ member_id: id, hand_no: 1 })))]))[0]!.id;
    await db.user(pres).commit(`select public.start_cycle($1)`, [cyc]);
  });

  it("marks the first turns as collected, and the next meeting goes to the next person", async () => {
    // 4 turns (A, B, C and the president); the first 3 were collected in the notebook
    await expect(db.user(outsider).q(`select public.set_collected_before($1, 3)`, [cyc])).rejects.toThrow(/not allowed/);
    await db.user(pres).commit(`select public.set_collected_before($1, 3)`, [cyc]);
    const mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [g]))[0]!.id;
    const who = await db.user(pres).q<{ position: number }>(`select position from public.cycle_slots where meeting_id = $1`, [mid]);
    expect(who.map((x) => x.position)).toEqual([4]);
  });

  it("can't be changed once a turn was paid at a meeting in NkapBook", async () => {
    await expect(db.user(pres).q(`select public.set_collected_before($1, 1)`, [cyc])).rejects.toThrow(/can no longer be changed/);
  });

  it("the cycle can be finished when every turn is collected, before or in NkapBook", async () => {
    await db.user(pres).commit(`select public.complete_cycle($1)`, [cyc]);
    const c = await db.user(pres).q<{ status: string }>(`select status from public.cycles where id = $1`, [cyc]);
    expect(c[0]!.status).toBe("completed");
  });
});
