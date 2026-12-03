import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let cyc: string;
let mid: string;
const m: Record<string, string> = {};
type Snap = {
  collectors: { name: string; bid: number; pot_amount: number; slot_id: string }[];
  bidding: { places: number; bidders: { name: string; hands_left: number }[] }[];
};
const snap = async (id: string) => (await db.user(pres).q<{ s: Snap }>(`select public.meeting_snapshot($1) s`, [id]))[0]!.s;
const fund = async () => +(await db.user(pres).q<{ b: string }>(`select fund_balance b from public.group_accounts where group_id = $1`, [gid]))[0]!.b;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Bidders', null, 'en', 'monthly', 1::smallint, 25000, null, 'Pa') as id`))[0]!.id;
  for (const n of ["Ann", "Ben", "Cho"]) m[n] = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, $2) returning id`, [gid, n]))[0]!.id;
  await db.user(pres).commit(`update public.members set hands = 2 where id = $1`, [m.Ben]);
  cyc = (await db.user(pres).commit<{ id: string }>(`select public.create_cycle($1, 'bidding', '2026-12-06') id`, [gid]))[0]!.id;
  await db.user(pres).commit(`select public.start_cycle($1)`, [cyc]);
  mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [gid]))[0]!.id;
});
afterAll(async () => db?.end());

describe("bidding njangi", () => {
  it("nobody collects until a bid is won; everyone who hasn't collected can bid", async () => {
    const s = await snap(mid);
    expect(s.collectors).toEqual([]);
    expect(s.bidding[0]!.places).toBe(1);
    expect(s.bidding[0]!.bidders.map((b) => [b.name, b.hands_left])).toEqual([["Ann", 1], ["Ben", 2], ["Cho", 1], ["Pa", 1]]);
  });

  it("only the group's officials record bids", async () => {
    await expect(db.user(outsider).q(`select public.record_bid($1, $2, 1000)`, [mid, m.Ann])).rejects.toThrow(/not allowed/);
  });

  it("the winner collects the pot minus the bid; the bid goes into the savings fund", async () => {
    await db.user(pres).commit(`select public.record_bid($1, $2, 15000)`, [mid, m.Ben]);
    const s = await snap(mid);
    expect(s.collectors.map((c) => [c.name, c.pot_amount, c.bid])).toEqual([["Ben", 125000, 15000]]);
    expect(await fund()).toBe(15000);
    expect(s.bidding[0]!.places).toBe(0);
    await expect(db.user(pres).q(`select public.record_bid($1, $2, 5000)`, [mid, m.Ann])).rejects.toThrow(/bid_full/);
  });

  it("a mistaken bid can be cancelled before the payout; the fund goes back", async () => {
    const slot = (await snap(mid)).collectors[0]!.slot_id;
    await db.user(pres).commit(`select public.cancel_bid($1)`, [slot]);
    expect((await snap(mid)).collectors).toEqual([]);
    expect(await fund()).toBe(0);
    await db.user(pres).commit(`select public.record_bid($1, $2, 12000)`, [mid, m.Ben]);
    expect(await fund()).toBe(12000);
  });

  it("each hand collects once: Ben can win again with his second hand, then no more", async () => {
    const mid2 = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2027-01-03') id`, [gid]))[0]!.id;
    expect((await snap(mid2)).bidding[0]!.bidders.find((b) => b.name === "Ben")!.hands_left).toBe(1);
    await db.user(pres).commit(`select public.record_bid($1, $2, 0)`, [mid2, m.Ben]);
    const mid3 = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2027-02-07') id`, [gid]))[0]!.id;
    expect((await snap(mid3)).bidding[0]!.bidders.map((b) => b.name)).toEqual(["Ann", "Cho", "Pa"]);
    await expect(db.user(pres).q(`select public.record_bid($1, $2, 1000)`, [mid3, m.Ben])).rejects.toThrow(/bid_collected/);
  });
});
