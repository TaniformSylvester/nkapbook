import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let other: string;
let mary: string;
let joe: string;
let loan: string;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(
    `select public.create_group('Savers', 'Buea', 'en', 'monthly', 1::smallint, 5000, null, 'Pa') as id`))[0]!.id;
  other = (await db.user(outsider).commit<{ id: string }>(
    `select public.create_group('Other', 'Buea', 'en', 'monthly', 1::smallint, 5000, null, 'O') as id`))[0]!.id;
  mary = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Mary') returning id`, [gid]))[0]!.id;
  joe = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Joe') returning id`, [gid]))[0]!.id;
  loan = randomUUID();
  await db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([
    { type: "fund_deposit", id: randomUUID(), group_id: gid, member_id: mary, amount: 30000, method: "cash" },
    { type: "fund_deposit", id: randomUUID(), group_id: gid, member_id: joe, amount: 10000, method: "cash" },
    { type: "loan", id: loan, group_id: gid, member_id: joe, principal: 10000, rate: 10, basis: "flat", start_date: "2026-01-01", due_date: "2026-03-01", method: "cash", guarantors: [] },
  ])]);
});
afterAll(async () => db?.end());

const fund = async () => Number((await db.user(pres).q<{ b: string }>(`select fund_balance b from public.group_accounts where group_id = $1`, [gid]))[0]!.b);

describe("savings share-out", () => {
  it("outsiders can't record a share-out for another group", async () => {
    await expect(db.user(outsider).q(`select public.record_shareout($1, $2, 'savings', 0, 0, '[]'::jsonb)`, [randomUUID(), gid])).rejects.toThrow(/not allowed/);
  });

  it("refuses entries for another group or anything but withdrawals and loan repayments", async () => {
    const bad = [{ type: "fund_withdrawal", id: randomUUID(), group_id: other, member_id: mary, amount: 1, method: "cash" }];
    await expect(db.user(pres).q(`select public.record_shareout($1, $2, 'savings', 1, 1, $3::jsonb)`, [randomUUID(), gid, JSON.stringify(bad)])).rejects.toThrow(/only withdraws/);
    const pay = [{ type: "fund_deposit", id: randomUUID(), group_id: gid, member_id: mary, amount: 1, method: "cash" }];
    await expect(db.user(pres).q(`select public.record_shareout($1, $2, 'savings', 1, 1, $3::jsonb)`, [randomUUID(), gid, JSON.stringify(pay)])).rejects.toThrow(/only withdraws/);
  });

  it("records withdrawals and loan settlements together, empties the fund, and is safe to send twice", async () => {
    // fund: 40,000 saved - 10,000 lent = 30,000 cash; Joe owes 11,000 (10% flat). Value 41,000.
    expect(await fund()).toBe(30000);
    const id = randomUUID();
    const ops = JSON.stringify([
      { type: "loan_repayment", id: randomUUID(), loan_id: loan, amount: 11000, method: "other", reason: "Share-out" },
      { type: "fund_withdrawal", id: randomUUID(), group_id: gid, member_id: mary, amount: 30750, method: "cash", note: "Share-out" },
      { type: "fund_withdrawal", id: randomUUID(), group_id: gid, member_id: joe, amount: 10250, method: "cash", note: "Share-out" },
    ]);
    const r = await db.user(pres).commit<{ r: { status: string } }>(`select public.record_shareout($1, $2, 'savings', 41000, 2, $3::jsonb) r`, [id, gid, ops]);
    expect(r[0]!.r.status).toBe("ok");
    expect(await fund()).toBe(0);
    expect((await db.user(pres).q<{ status: string }>(`select status from public.loans where id = $1`, [loan]))[0]!.status).toBe("repaid");
    const again = await db.user(pres).commit<{ r: { status: string } }>(`select public.record_shareout($1, $2, 'savings', 41000, 2, $3::jsonb) r`, [id, gid, ops]);
    expect(again[0]!.r.status).toBe("already_recorded");
    expect(await fund()).toBe(0);
  });

  it("a failing entry cancels the whole share-out", async () => {
    const id = randomUUID();
    const ops = JSON.stringify([
      { type: "fund_withdrawal", id: randomUUID(), group_id: gid, member_id: mary, amount: 100, method: "cash" },
      { type: "loan_repayment", id: randomUUID(), loan_id: randomUUID(), amount: 1, method: "other" },
    ]);
    await expect(db.user(pres).q(`select public.record_shareout($1, $2, 'savings', 100, 1, $3::jsonb)`, [id, gid, ops])).rejects.toThrow();
    expect(await db.user(pres).q(`select 1 from public.fund_shareouts where id = $1`, [id])).toHaveLength(0);
    expect(await fund()).toBe(0);
  });

  it("officials see their share-outs; nobody can edit them; other groups can't see them", async () => {
    expect(await db.user(pres).q(`select * from public.fund_shareouts where group_id = $1`, [gid])).toHaveLength(1);
    expect(await db.user(outsider).q(`select * from public.fund_shareouts where group_id = $1`, [gid])).toHaveLength(0);
    await expect(db.admin(`update public.fund_shareouts set total = 1 where group_id = $1`, [gid])).rejects.toThrow(/cannot be edited/);
  });
});
