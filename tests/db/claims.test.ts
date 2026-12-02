import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let mary: string;
let token: string;

const claim = async (amount: number, ref: string, method = "mtn_momo", t = token) =>
  (await db.as<{ r: string }>({ role: "service_role" }, `select public.claim_payment($1, $2, $3, $4, '10.1.1.1') r`, [t, amount, method, ref], true))[0]!.r;
const claims = () => db.user(pres).q<{ id: string; status: string; amount: string; entry_id: string | null }>(
  `select id, status, amount, entry_id from public.payment_claims where member_id = $1 order by claimed_at`, [mary]);

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(
    `select public.create_group('MoMo Njangi', 'Douala', 'en', 'monthly', 1::smallint, 10000, null, 'Pa') as id`))[0]!.id;
  mary = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Mary') returning id`, [gid]))[0]!.id;
  token = (await db.user(pres).commit<{ t: string }>(`select public.reset_member_link($1) t`, [mary]))[0]!.t;
});
afterAll(async () => db?.end());

describe("I've paid by MoMo", () => {
  it("only the server can take a claim (not signed-in users, not the public)", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await expect(db.as({ role, userId: pres }, `select public.claim_payment($1, 1000, 'mtn_momo', 'MP1234', 'x')`, [token])).rejects.toThrow(/permission denied/);
    }
  });

  it("a member reports a payment; it doesn't count until an official confirms", async () => {
    expect(await claim(10000, "MP261204.1234")).toBe("ok");
    const owing = await db.user(pres).q<{ c: string }>(`select contributions_paid c from public.member_balances where member_id = $1`, [mary]);
    expect(+owing[0]!.c).toBe(0);
    expect((await claims()).map((c) => c.status)).toEqual(["pending"]);
  });

  it("refuses the same transaction ID twice, bad amounts and short references", async () => {
    expect(await claim(10000, "mp261204.1234")).toBe("duplicate");
    expect(await claim(0, "MP999999")).toBe("invalid");
    expect(await claim(500, "MP1")).toBe("invalid");
    expect(await claim(500, "MP777777", "cash")).toBe("invalid");
    expect(await claim(500, "MP777777", "mtn_momo", "x".repeat(43))).toBe("not_found");
  });

  it("other groups' officials can't see or decide it", async () => {
    const id = (await claims())[0]!.id;
    expect(await db.user(outsider).q(`select * from public.payment_claims where id = $1`, [id])).toHaveLength(0);
    await expect(db.user(outsider).q(`select public.decide_claim($1, true)`, [id])).rejects.toThrow(/not allowed/);
    await expect(db.user(pres).q(`update public.payment_claims set status = 'confirmed' where id = $1`, [id])).rejects.toThrow(/permission denied/);
  });

  it("confirming records the payment (at the open meeting), once", async () => {
    const mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [gid]))[0]!.id;
    const id = (await claims())[0]!.id;
    expect((await db.user(pres).commit<{ r: string }>(`select public.decide_claim($1, true) r`, [id]))[0]!.r).toBe("ok");
    expect((await db.user(pres).commit<{ r: string }>(`select public.decide_claim($1, true) r`, [id]))[0]!.r).toBe("already_decided");
    const e = await db.user(pres).q<{ kind: string; amount: string; meeting_id: string; momo_ref: string }>(
      `select e.kind, e.amount, e.meeting_id, e.momo_ref from public.ledger_entries e join public.payment_claims c on c.entry_id = e.id where c.id = $1`, [id]);
    expect(e[0]).toMatchObject({ kind: "contribution_paid", meeting_id: mid, momo_ref: "MP261204.1234" });
    expect(+e[0]!.amount).toBe(10000);
  });

  it("turning a claim down records nothing, and the member sees it on their link", async () => {
    expect(await claim(3000, "OM555666", "orange_money")).toBe("ok");
    const id = (await claims())[1]!.id;
    await db.user(pres).commit(`select public.decide_claim($1, false)`, [id]);
    expect((await claims()).map((c) => [c.status, c.entry_id === null])).toEqual([["confirmed", false], ["rejected", true]]);
    const v = (await db.as<{ v: { claims: { status: string }[] } }>({ role: "service_role" }, `select public.member_view($1, '10.1.1.2') v`, [token], true))[0]!.v;
    expect(v.claims.map((c) => c.status)).toEqual(["rejected", "confirmed"]);
  });

  it("a turned-down reference can be sent again (e.g. after a typo)", async () => {
    expect(await claim(3000, "OM555666", "orange_money")).toBe("ok");
  });
});
