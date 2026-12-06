import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let outsider: string;
let gid: string;
let mid: string;
let ann: string;
const status = () => db.user(pres).q<{ name: string; role: string; changed_after: boolean }>(`select name, role, changed_after from public.meeting_approval_status where meeting_id = $1`, [mid]);

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  outsider = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(`select public.create_group('Sign-off', null, 'en', 'monthly', 1::smallint, 5000, null, 'Pa') as id`))[0]!.id;
  ann = (await db.user(pres).commit<{ id: string }>(`insert into public.members (group_id, name) values ($1, 'Ann') returning id`, [gid]))[0]!.id;
  mid = (await db.user(pres).commit<{ id: string }>(`select public.open_meeting($1, '2026-12-06') id`, [gid]))[0]!.id;
});
afterAll(async () => db?.end());

describe("digital sign-off", () => {
  it("a meeting can only be approved once it is closed, and only by its officials", async () => {
    await expect(db.user(pres).q(`select public.approve_meeting($1)`, [mid])).rejects.toThrow(/approve_open/);
    await db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([{ type: "close", id: randomUUID(), meeting_id: mid, at: new Date().toISOString() }])]);
    await expect(db.user(outsider).q(`select public.approve_meeting($1)`, [mid])).rejects.toThrow(/not allowed/);
  });

  it("records the approval in the official's name and role", async () => {
    await db.user(pres).commit(`select public.approve_meeting($1)`, [mid]);
    expect(await status()).toEqual([{ name: "Pa", role: "president", changed_after: false }]);
    await expect(db.admin(`delete from public.meeting_approvals where meeting_id = $1`, [mid])).rejects.toThrow(/cannot be edited/);
  });

  it("a correction after approval marks it out of date; approving again clears it", async () => {
    await new Promise((r) => setTimeout(r, 20));
    await db.user(pres).commit(`select public.sync_ops($1::jsonb)`, [JSON.stringify([{ type: "payment", id: randomUUID(), meeting_id: mid, member_id: ann, amount: 5000, method: "cash", at: new Date().toISOString() }])]);
    expect((await status())[0]!.changed_after).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    await db.user(pres).commit(`select public.approve_meeting($1)`, [mid]);
    expect((await status())[0]!.changed_after).toBe(false);
  });

  it("other groups can't see the approvals", async () => {
    expect(await db.user(outsider).q(`select * from public.meeting_approval_status where meeting_id = $1`, [mid])).toHaveLength(0);
  });
});
