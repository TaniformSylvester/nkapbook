import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let otherGid: string;
let mary: string;
let paul: string;
let token: string;
const server = { role: "service_role" as const };
const today = () => new Date().toISOString().slice(0, 10);

const claim = async (amount: number, ref: string, on: string | null = today()) =>
  (await db.as<{ r: { result: string; claim_id?: string; group_id?: string } }>(server,
    `select public.claim_bank_payment($1, $2, $3, $4, 'Bamenda', '10.2.2.2') r`, [token, amount, ref, on], true))[0]!.r;
const deposit = async (amount: number, ref: string | null, who = pres, g = gid) => {
  const id = randomUUID();
  await db.user(who).commit(`insert into public.bank_deposits (id, group_id, amount, deposited_on, reference, depositor) values ($1, $2, $3, $4, $5, 'x')`,
    [id, g, amount, today(), ref]);
  return id;
};
const match = async (d: string, c: string | null, m: string | null = null, who = pres) =>
  (await db.user(who).commit<{ r: string }>(`select public.match_deposit($1, $2, $3) r`, [d, c, m]))[0]!.r;
const paid = async (m: string) =>
  +(await db.user(pres).q<{ c: string }>(`select contributions_paid c from public.member_balances where member_id = $1`, [m]))[0]!.c;
const newGroup = async (who: string) => (await db.user(who).commit<{ id: string }>(
  `select public.create_group('Bank Njangi', 'Douala', 'en', 'monthly', 1::smallint, 10000, null, 'Pa') as id`))[0]!.id;
const addMember = async (name: string) =>
  (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, $2) returning id`, [gid, name]))[0]!.id;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = await newGroup(pres);
  otherGid = await newGroup(outsider);
  mary = await addMember("Mary");
  paul = await addMember("Paul");
  token = (await db.user(pres).commit<{ t: string }>(`select public.reset_member_link($1) t`, [mary]))[0]!.t;
});
afterAll(async () => db?.end());

describe("bank check", () => {
  it("gives every member a code, private to the group", async () => {
    const rows = await db.user(pres).q<{ n: number }>(`select n from public.member_pay_codes where group_id = $1 order by n`, [gid]);
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3]);
    expect(await db.user(outsider).q(`select * from public.member_pay_codes where group_id = $1`, [gid])).toHaveLength(0);
    expect((await db.as<{ n: number }>(server, `select public.member_pay_code($1) n`, [token]))[0]!.n).toBe(2);
    await expect(db.user(pres).q(`select public.member_pay_code($1)`, [token])).rejects.toThrow(/permission denied/);
  });

  it("a bank claim can't be confirmed on the slip alone", async () => {
    const c = await claim(10000, "SLIP-001");
    expect(c).toMatchObject({ result: "ok", group_id: gid });
    expect((await db.user(pres).commit<{ r: string }>(`select public.decide_claim($1, true) r`, [c.claim_id]))[0]!.r).toBe("needs_deposit");
    expect(await paid(mary)).toBe(0);
  });

  it("refuses reused slip numbers and impossible dates, and only takes claims from the server", async () => {
    expect((await claim(10000, "slip-001")).result).toBe("duplicate");
    expect((await claim(10000, "SLIP-F", "2099-01-01")).result).toBe("bad_date");
    expect((await claim(10000, "SLIP-F", "2020-01-01")).result).toBe("bad_date");
    await expect(db.user(pres).q(`select public.claim_bank_payment($1, 1, 'ABCD', null, null, 'x')`, [token])).rejects.toThrow(/permission denied/);
  });

  it("a deposit of another amount doesn't match; the right one confirms, once", async () => {
    const c = (await db.user(pres).q<{ id: string }>(`select id from public.payment_claims where reference = 'SLIP-001'`))[0]!.id;
    const small = await deposit(1000, "SLIP-001");
    expect(await match(small, c)).toBe("amount_differs");
    const good = await deposit(10000, null);
    expect(await match(good, c)).toBe("ok");
    expect(await paid(mary)).toBe(10000);
    const c2 = (await claim(10000, "SLIP-002")).claim_id!;
    expect(await match(good, c2)).toBe("already_used"); // two members can't use the same money
    expect(await match(small, c)).toBe("already_decided");
    // a used deposit can't be deleted, a free one can
    await db.user(pres).commit(`delete from public.bank_deposits where id = any($1)`, [[good, small]]);
    expect((await db.user(pres).q<{ id: string }>(`select id from public.bank_deposits where group_id = $1`, [gid])).map((x) => x.id)).toEqual([good]);
  });

  it("recording a deposit for a member settles the claim they already sent", async () => {
    const d = await deposit(10000, "B-77");
    expect(await match(d, null, mary)).toBe("ok");
    expect(await paid(mary)).toBe(20000);
    expect(await db.user(pres).q(`select 1 from public.payment_claims where group_id = $1 and status = 'pending'`, [gid])).toHaveLength(0);
    const p = await deposit(5000, "B-78");
    expect(await match(p, null, paul)).toBe("ok");
    expect(await paid(paul)).toBe(5000);
  });

  it("after a correction, the deposit is free again", async () => {
    const d = (await db.user(pres).q<{ id: string; entry_id: string }>(`select id, entry_id from public.bank_deposits where reference = 'B-78'`))[0]!;
    const free = async () => (await db.user(pres).q<{ free: boolean }>(`select free from public.bank_deposit_list where id = $1`, [d.id]))[0]!.free;
    expect(await free()).toBe(false);
    await db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([{ type: "reverse", id: randomUUID(), reverses: d.entry_id, reason: "Wrong member", at: new Date().toISOString() }])]);
    expect(await free()).toBe(true);
    expect(await match(d.id, null, mary)).toBe("ok");
    expect(await paid(paul)).toBe(0);
  });

  it("keeps other groups out", async () => {
    const d = await deposit(700, "B-79");
    expect(await db.user(outsider).q(`select * from public.bank_deposits where group_id = $1`, [gid])).toHaveLength(0);
    expect(await db.user(outsider).q(`select * from public.bank_deposit_list where group_id = $1`, [gid])).toHaveLength(0);
    await expect(deposit(1, null, outsider)).rejects.toThrow(/row-level security/);
    await expect(match(d, null, mary, outsider)).rejects.toThrow(/not allowed/);
    const theirs = await deposit(700, null, outsider, otherGid);
    await expect(match(theirs, null, mary, outsider)).rejects.toThrow(/not allowed/);
    await expect(db.user(pres).q(`update public.bank_deposits set entry_id = null`)).rejects.toThrow(/permission denied/);
    await expect(db.as({ role: "anon" }, `select * from public.bank_deposits`)).rejects.toThrow(/permission denied/);
  });

  it("only the group's officials can open slip photos", async () => {
    const name = `${gid}/${randomUUID()}.jpg`;
    await db.admin(`insert into storage.objects (bucket_id, name) values ('slips', $1)`, [name]);
    expect(await db.user(pres).q(`select 1 from storage.objects where name = $1`, [name])).toHaveLength(1);
    expect(await db.user(outsider).q(`select 1 from storage.objects where name = $1`, [name])).toHaveLength(0);
    await expect(db.user(pres).q(`insert into storage.objects (bucket_id, name) values ('slips', $1)`, [name])).rejects.toThrow(/row-level security/);
  });
});
