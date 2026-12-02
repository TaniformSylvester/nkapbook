import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let other: string;
let gid: string;
const fcm = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;
const keys = ["BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", "tBHItJI5svbpez7KI4CCXg"] as const;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  other = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Alerts', null, 'en', 'monthly', 1::smallint, 1000, null, 'Pa') as id`))[0]!.id;
});
afterAll(async () => db?.end());

const targets = async (g: string) => (await db.as<{ endpoint: string }>({ role: "service_role" }, `select endpoint from public.push_targets($1)`, [g], true)).map((r) => r.endpoint);

describe("phone alerts for officials", () => {
  it("an official saves this phone; only real push services are accepted", async () => {
    await db.user(pres).commit(`select public.save_push_subscription($1, $2, $3)`, [fcm("a1"), ...keys]);
    await expect(db.user(pres).q(`select public.save_push_subscription('https://evil.example/x', $1, $2)`, [...keys])).rejects.toThrow(/push_endpoint_known/);
    await expect(db.user(pres).q(`select public.save_push_subscription('http://fcm.googleapis.com/x', $1, $2)`, [...keys])).rejects.toThrow(/push_endpoint_known/);
    expect(await targets(gid)).toEqual([fcm("a1")]);
  });

  it("people see only their own phones, and can't write the table directly", async () => {
    expect(await db.user(other).q(`select * from public.push_subscriptions`)).toHaveLength(0);
    await expect(db.user(other).q(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)`, [other, fcm("x"), ...keys])).rejects.toThrow(/permission denied/);
  });

  it("someone who isn't an official of the group gets no alerts for it", async () => {
    await db.user(other).commit(`select public.save_push_subscription($1, $2, $3)`, [fcm("b1"), ...keys]);
    expect(await targets(gid)).toEqual([fcm("a1")]);
  });

  it("a phone moves to whoever signs in on it", async () => {
    await db.user(other).commit(`select public.save_push_subscription($1, $2, $3)`, [fcm("a1"), ...keys]);
    expect(await targets(gid)).toEqual([]);
    await db.user(pres).commit(`select public.save_push_subscription($1, $2, $3)`, [fcm("a1"), ...keys]);
    await db.user(pres).commit(`select public.remove_push_subscription($1)`, [fcm("a1")]);
    expect(await targets(gid)).toEqual([]);
  });

  it("signing keys are created once and only the server can read them", async () => {
    const a = await db.as<{ k: { public: string } }>({ role: "service_role" }, `select public.set_vapid_keys('pub1', 'priv1') k`, [], true);
    const b = await db.as<{ k: { public: string } }>({ role: "service_role" }, `select public.set_vapid_keys('pub2', 'priv2') k`, [], true);
    expect(a[0]!.k.public).toBe("pub1");
    expect(b[0]!.k.public).toBe("pub1");
    await expect(db.user(pres).q(`select public.vapid_keys()`)).rejects.toThrow(/permission denied/);
    await expect(db.user(pres).q(`select public.push_targets($1)`, [gid])).rejects.toThrow(/permission denied/);
  });
});
