import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Db, phone } from "./helpers";

let db: Db;
let pres: string;
let gid: string;
const tokens: Record<string, string> = {};

type Rec = { group_id: string; meetings: number; on_time: number; streak: number; since: string } | null;
const record = async (token: string, role: "service_role" | "anon" | "authenticated" = "service_role") =>
  (await db.as<{ r: Rec }>({ role }, `select public.member_record($1) r`, [token]))[0]!.r;

beforeAll(async () => {
  db = await Db.connect();
  pres = await db.createUser(phone());
  gid = (await db.user(pres).commit<{ id: string }>(
    `select public.create_group('Record Njangi', 'Buea', 'en', 'monthly', 5::smallint, 5000, '2026-01-05', 'Pa Joe') as id`))[0]!.id;
  const rows = await db.user(pres).commit<{ id: string; name: string }>(
    `insert into public.members (group_id, name, phone) values ($1, 'Late Lucy', $2), ($1, 'Early Eric', $3), ($1, 'New Nina', $4) returning id, name`,
    [gid, phone(), phone(), phone()]);
  const id = (n: string) => rows.find((r) => r.name === n)!.id;
  // Three meetings, each with 5,000 due from Lucy and Eric. Nina joins at the last one.
  const meetings = await db.admin<{ id: string }>(
    `insert into public.meetings (group_id, date, status) values ($1, '2026-01-05', 'closed'), ($1, '2026-02-05', 'closed'), ($1, '2026-03-05', 'closed') returning id`, [gid]);
  const [m1, m2, m3] = meetings.map((m) => m.id);
  const add = (member: string, meeting: string, kind: string, amount: number) =>
    db.admin(`insert into public.ledger_entries (id, group_id, member_id, meeting_id, kind, amount, method) values ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), gid, member, meeting, kind, amount, kind === "contribution_paid" ? "cash" : null]);
  for (const m of [m1!, m2!, m3!]) for (const who of ["Late Lucy", "Early Eric"]) await add(id(who), m, "contribution_due", 5000);
  await add(id("New Nina"), m3!, "contribution_due", 5000);
  // Lucy pays at the first meeting, misses the second, catches up at the third.
  await add(id("Late Lucy"), m1!, "contribution_paid", 5000);
  await add(id("Late Lucy"), m3!, "contribution_paid", 10000);
  // Eric pays everything ahead at the first meeting.
  await add(id("Early Eric"), m1!, "contribution_paid", 15000);
  for (const who of ["Late Lucy", "Early Eric", "New Nina"]) {
    tokens[who] = (await db.user(pres).commit<{ t: string }>(`select public.reset_member_link($1) t`, [id(who)]))[0]!.t;
  }
});
afterAll(async () => db?.end());

describe("member record", () => {
  it("counts the meetings a member was up to date at, and the run back from the latest", async () => {
    expect(await record(tokens["Late Lucy"]!)).toMatchObject({ group_id: gid, meetings: 3, on_time: 2, streak: 1, since: "2026-01-05" });
  });

  it("paying ahead counts as up to date", async () => {
    expect(await record(tokens["Early Eric"]!)).toMatchObject({ meetings: 3, on_time: 3, streak: 3 });
  });

  it("a member who hasn't paid their only due is not up to date", async () => {
    expect(await record(tokens["New Nina"]!)).toMatchObject({ meetings: 1, on_time: 0, streak: 0 });
  });

  it("only the server can read it, and only with a valid link", async () => {
    await expect(record(tokens["Late Lucy"]!, "anon")).rejects.toThrow(/permission denied/);
    await expect(record(tokens["Late Lucy"]!, "authenticated")).rejects.toThrow(/permission denied/);
    expect(await record("x".repeat(43))).toBeNull();
    expect(await record("not a token")).toBeNull();
  });
});
