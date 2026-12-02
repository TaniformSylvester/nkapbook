import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let a: string; // president of the inviting group
let b: string; // president of the invited group
let admin: string;
let ga: string;
let gb: string;
const code = (id: string) => `NKAP-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
const create = (uid: string, name: string, ref: string | null) =>
  db.user(uid).commit<{ id: string }>(`select public.create_group($1, null, 'en', 'monthly', 1::smallint, 5000, null, 'P', 'XAF', $2) as id`, [name, ref]).then((r) => r[0]!.id);
const group = (id: string) => db.admin(`select plan, paid_until::text, referred_by from public.groups where id = $1`, [id]).then((r) => r[0] as { plan: string; paid_until: string; referred_by: string | null });

beforeAll(async () => {
  db = await Db.connect();
  a = await db.createUser(phone());
  b = await db.createUser(phone());
  admin = await db.createUser(phone());
  await db.admin(`insert into public.platform_admins (user_id) values ($1)`, [admin]);
  ga = await create(a, "Inviting Njangi", null);
});
afterAll(async () => db?.end());

describe("refer a group", () => {
  it("a group created through an invite link remembers who invited it", async () => {
    gb = await create(b, "Invited Njangi", code(ga));
    expect((await group(gb)).referred_by).toBe(ga);
  });

  it("inviting yourself doesn't count; nonsense codes are ignored", async () => {
    expect((await group(await create(a, "My second group", code(ga)))).referred_by).toBeNull();
    expect((await group(await create(b, "Typo", "NKAP-ZZZZZZ"))).referred_by).toBeNull();
  });

  it("officials can't change who invited their group", async () => {
    await expect(db.user(b).q(`update public.groups set referred_by = null where id = $1`, [gb])).rejects.toThrow(/can't be changed/);
  });

  it("the invited group's first payment gives both groups one free month, once", async () => {
    const before = { a: (await group(ga)).paid_until, b: (await group(gb)).paid_until };
    // month by month, like Postgres (31 Jan + 1 month = 28 Feb)
    const addMonths = async (d: string, n: number) => {
      let x = d;
      for (let i = 0; i < n; i++) x = (await db.admin(`select ($1::date + interval '1 month')::date::text d`, [x]))[0]!.d as string;
      return x;
    };
    await db.user(admin).commit(`select public.admin_record_subscription($1, 1, 2000, 'mtn_momo', 'MP1')`, [gb]);
    expect((await group(gb)).paid_until).toBe(await addMonths(before.b, 2)); // 1 paid + 1 free, from the trial end
    expect((await group(ga)).paid_until).toBe(await addMonths(before.a, 1)); // 1 free
    const hist = await db.user(a).q<{ amount: string; note: string }>(`select amount, note from public.subscription_payments where group_id = $1`, [ga]);
    expect(hist.map((h) => [+h.amount, h.note])).toEqual([[0, "Free month: a group you invited subscribed"]]);
    // a second payment gives no more free months
    await db.user(admin).commit(`select public.admin_record_subscription($1, 1, 2000, 'mtn_momo', 'MP2')`, [gb]);
    expect((await group(ga)).paid_until).toBe(await addMonths(before.a, 1));
  });

  it("officials see how many groups joined through their link", async () => {
    const s = await db.user(a).q<{ s: { joined: number; rewarded: number } }>(`select public.referral_stats($1) s`, [ga]);
    expect(s[0]!.s).toEqual({ joined: 1, rewarded: 1 });
    await expect(db.user(b).q(`select public.referral_stats($1)`, [ga])).rejects.toThrow(/not allowed/);
  });
});
