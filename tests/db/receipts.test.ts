import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let mary: string;
let mid: string;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Receipts', null, 'en', 'monthly', 1::smallint, 5000, null, 'Pa') as id`))[0]!.id;
  mary = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Mary') returning id`, [gid]))[0]!.id;
  mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [gid]))[0]!.id;
});
afterAll(async () => db?.end());

describe("receipt log", () => {
  it("officials log receipts in their own name; others can't log or read them", async () => {
    await db.user(pres).commit(`insert into public.receipt_log (group_id, member_id, meeting_id, sent_by) values ($1, $2, $3, $4)`, [gid, mary, mid, pres]);
    await expect(db.user(pres).q(`insert into public.receipt_log (group_id, member_id, meeting_id, sent_by) values ($1, $2, $3, $4)`, [gid, mary, mid, outsider])).rejects.toThrow(/row-level security/);
    await expect(db.user(outsider).q(`insert into public.receipt_log (group_id, member_id, meeting_id, sent_by) values ($1, $2, $3, $4)`, [gid, mary, mid, outsider])).rejects.toThrow(/row-level security/);
    expect(await db.user(pres).q(`select * from public.receipt_log where meeting_id = $1`, [mid])).toHaveLength(1);
    expect(await db.user(outsider).q(`select * from public.receipt_log where meeting_id = $1`, [mid])).toHaveLength(0);
  });
});
