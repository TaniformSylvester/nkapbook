import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let pot: string;
const m: Record<string, string> = {};

type Snap = {
  collectors: { name: string; pot_name: string | null; pot_amount: number }[];
  members: { name: string; due_today: number; dues: { pot: string | null; amount: number }[] }[];
};

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Two Pots', null, 'en', 'monthly', 1::smallint, 5000, null, 'Pa') as id`))[0]!.id;
  for (const n of ["Ann", "Ben", "Cho"]) m[n] = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, $2) returning id`, [gid, n]))[0]!.id;
  m.Pa = (await db.user(pres).q<{ id: string }>(`select id from public.members where group_id = $1 and name = 'Pa'`, [gid]))[0]!.id;
  // main pot: everybody, 5,000 a hand, drawn order
  const main = (await db.user(pres).commit<{ id: string }>(`select public.create_cycle($1, 'draw', '2026-12-06') id`, [gid]))[0]!.id;
  await db.user(pres).commit(`select public.start_cycle($1)`, [main]);
});
afterAll(async () => db?.end());

describe("several pots in one group", () => {
  it("officials add a pot with its own members and hands; others can't", async () => {
    pot = (await db.user(pres).commit<{ id: string }>(`insert into public.pots (group_id, name, contribution_per_hand, created_by) values ($1, 'Big njangi', 50000, $2) returning id`, [gid, pres]))[0]!.id;
    await db.user(pres).commit(`insert into public.pot_members (pot_id, group_id, member_id, hands) values ($1, $2, $3, 1), ($1, $2, $4, 2)`, [pot, gid, m.Ann, m.Ben]);
    await expect(db.user(outsider).q(`insert into public.pots (group_id, name, contribution_per_hand, created_by) values ($1, 'X', 1, $2)`, [gid, outsider])).rejects.toThrow(/row-level security/);
    expect(await db.user(outsider).q(`select * from public.pot_members where pot_id = $1`, [pot])).toHaveLength(0);
  });

  it("a pot gets its own turn order: only its members, one turn per hand", async () => {
    const c = (await db.user(pres).commit<{ id: string }>(`select public.create_cycle($1, 'manual', '2026-12-06', $2::jsonb, null, $3) id`,
      [gid, JSON.stringify([{ member_id: m.Ben, hand_no: 1 }, { member_id: m.Ann, hand_no: 1 }, { member_id: m.Ben, hand_no: 2 }]), pot]))[0]!.id;
    await db.user(pres).commit(`select public.start_cycle($1)`, [c]);
    const slots = await db.user(pres).q<{ member_id: string }>(`select member_id from public.cycle_slots where cycle_id = $1 order by position`, [c]);
    expect(slots.map((s) => s.member_id)).toEqual([m.Ben, m.Ann, m.Ben]);
    // a member who isn't in the pot can't be put in its order
    await expect(db.user(pres).q(`select public.create_cycle($1, 'manual', '2026-12-06', $2::jsonb, null, $3)`,
      [gid, JSON.stringify([{ member_id: m.Cho, hand_no: 1 }]), pot])).rejects.toThrow();
  });

  it("at a meeting, each member owes every pot they're in, and each pot has its own collector and money", async () => {
    const mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [gid]))[0]!.id;
    const s = (await db.user(pres).q<{ s: Snap }>(`select public.meeting_snapshot($1) s`, [mid]))[0]!.s;
    const due = Object.fromEntries(s.members.map((x) => [x.name, x.due_today]));
    expect(due).toEqual({ Ann: 55000, Ben: 105000, Cho: 5000, Pa: 5000 });
    expect(s.members.find((x) => x.name === "Ben")!.dues).toEqual([{ pot: null, amount: 5000 }, { pot: "Big njangi", amount: 100000 }]);
    const big = s.collectors.find((c) => c.pot_name === "Big njangi")!;
    expect(big).toMatchObject({ name: "Ben", pot_amount: 150000 });
    const main = s.collectors.find((c) => c.pot_name === null)!;
    expect(main.pot_amount).toBe(20000);
  });

  it("a closed pot adds nothing at later meetings", async () => {
    await db.user(pres).commit(`update public.pots set status = 'closed' where id = $1`, [pot]);
    const mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2027-01-03') id`, [gid]))[0]!.id;
    const s = (await db.user(pres).q<{ s: Snap }>(`select public.meeting_snapshot($1) s`, [mid]))[0]!.s;
    expect(s.members.find((x) => x.name === "Ben")!.due_today).toBe(5000);
    expect(s.collectors.every((c) => c.pot_name === null)).toBe(true);
  });
});
