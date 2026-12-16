"use server";
import { createPlan, parseGuests } from "@/lib/event-plan";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { errorKey, type ActionResult } from "@/lib/actions";
import { parseAmount } from "@/lib/forms";
import { METHODS, type Method } from "@/lib/offline/types";
import { loadShareout } from "@/lib/shareout-data";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const FINE_TYPES = ["late_payment", "absence", "lateness", "misconduct", "custom"] as const;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const method = (f: FormData): Method => (METHODS as string[]).includes(str(f, "method")) ? (str(f, "method") as Method) : "cash";
const opId = (f: FormData) => (UUID.test(str(f, "op_id")) ? str(f, "op_id") : randomUUID());

/** Send ops through sync_ops (same idempotent path as meeting mode). */
async function run(gid: string, ops: Record<string, unknown>[]): Promise<ActionResult> {
  const sb = await supabaseServer();
  const at = new Date().toISOString();
  const { data, error } = await sb.rpc("sync_ops", { p_ops: ops.map((o) => ({ at, ...o })) });
  if (error) return { error: errorKey(error) };
  const bad = (data as { ok: boolean; error?: string }[]).find((r) => !r.ok);
  if (bad) return { error: errorKey({ message: bad.error }), message: bad.error };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}

export async function recordFund(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = parseAmount(str(f, "amount"));
  const member = str(f, "member_id");
  if (!amount) return { error: "invalid" };
  return run(gid, [{
    type: str(f, "kind") === "fund_withdrawal" ? "fund_withdrawal" : "fund_deposit",
    id: opId(f), group_id: gid, member_id: UUID.test(member) ? member : null,
    amount, method: method(f), note: str(f, "note").slice(0, 500),
  }]);
}

export async function addFine(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = parseAmount(str(f, "amount"));
  const type = str(f, "fine_type");
  if (!amount || !UUID.test(str(f, "member_id")) || !(FINE_TYPES as readonly string[]).includes(type)) return { error: "invalid" };
  return run(gid, [{ type: "fine", id: opId(f), group_id: gid, member_id: str(f, "member_id"), fine_type: type, amount, note: str(f, "note").slice(0, 500) }]);
}

export async function payFine(gid: string, fineId: string, amount: number, id: string) {
  await run(gid, [{ type: "fine_payment", id, fine_id: fineId, amount, method: "cash" }]);
}

export async function reverseEntry(gid: string, entryId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const reason = str(f, "reason");
  if (reason.length < 3 || !UUID.test(entryId)) return { error: "invalid" };
  return run(gid, [{ type: "reverse", id: opId(f), reverses: entryId, reason: reason.slice(0, 500) }]);
}

export async function addRule(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = parseAmount(str(f, "amount"));
  const type = str(f, "fine_type");
  if (!amount || !(FINE_TYPES as readonly string[]).includes(type)) return { error: "invalid" };
  const sb = await supabaseServer();
  const { error } = await sb.from("fine_rules").insert({ group_id: gid, type, amount, label: str(f, "label").slice(0, 80) || null });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}

export async function toggleRule(gid: string, ruleId: string, active: boolean) {
  const sb = await supabaseServer();
  await sb.from("fine_rules").update({ active }).eq("id", ruleId).eq("group_id", gid);
  revalidatePath(`/app/g/${gid}`, "layout");
}

export async function applyRules(gid: string, meetingId: string, _p: ActionResult): Promise<ActionResult> {
  if (!UUID.test(meetingId)) return { error: "invalid" };
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("apply_fine_rules", { p_meeting: meetingId });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true, message: String(data ?? 0) };
}

export async function giveLoan(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const principal = parseAmount(str(f, "principal"));
  const rate = Number(str(f, "rate").replace(",", "."));
  const start = str(f, "start_date");
  const due = str(f, "due_date");
  const member = str(f, "member_id");
  if (!principal || !UUID.test(member) || !(rate >= 0 && rate <= 100) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(due) || due < start) {
    return { error: "invalid" };
  }
  const id = opId(f);
  const res = await run(gid, [{
    type: "loan", id, group_id: gid, member_id: member, principal, rate,
    basis: str(f, "basis") === "flat" ? "flat" : "per_month", start_date: start, due_date: due,
    method: method(f), note: str(f, "note").slice(0, 500),
    guarantors: f.getAll("guarantors").map(String).filter((g) => UUID.test(g) && g !== member),
  }]);
  if (res?.error) return res;
  redirect(`/app/g/${gid}/money/loans/${id}`);
}

export async function loanEntry(gid: string, loanId: string, kind: "loan_repayment" | "loan_interest", _p: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = parseAmount(str(f, "amount"));
  if (!amount || !UUID.test(loanId)) return { error: "invalid" };
  if (kind === "loan_interest" && str(f, "reason").length < 3) return { error: "invalid" };
  return run(gid, [{ type: kind, id: opId(f), loan_id: loanId, amount, method: method(f), momo_ref: str(f, "momo_ref"), reason: str(f, "reason") }]);
}

export async function addGuarantor(gid: string, loanId: string, f: FormData) {
  const member = str(f, "member_id");
  if (!UUID.test(member) || !UUID.test(loanId)) return;
  const sb = await supabaseServer();
  await sb.from("loan_guarantors").insert({ group_id: gid, loan_id: loanId, member_id: member });
  revalidatePath(`/app/g/${gid}/money/loans/${loanId}`);
}

export async function removeGuarantor(gid: string, loanId: string, memberId: string) {
  const sb = await supabaseServer();
  await sb.from("loan_guarantors").delete().eq("loan_id", loanId).eq("member_id", memberId);
  revalidatePath(`/app/g/${gid}/money/loans/${loanId}`);
}

const EVENT_KINDS = ["death", "birth", "wedding", "party", "anniversary", "visit", "other"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateOrNull = (v: string) => (DATE.test(v) ? v : null);

export async function createEvent(gid: string, eventId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const title = str(f, "title").slice(0, 120);
  const rawAmount = str(f, "amount");
  // 0 or empty = no collection (paid from the events money, or only gifts in kind)
  const def = /^[0\s]*$/.test(rawAmount) ? 0 : parseAmount(rawAmount);
  const forMember = str(f, "for_member_id");
  if (!title || def === null) return { error: "invalid" };
  const amounts = [...f.entries()]
    .filter(([k]) => k.startsWith("amt_") && UUID.test(k.slice(4)))
    .map(([k, v]) => ({ member_id: k.slice(4), amount: parseAmount(String(v)) ?? 0 }))
    .filter((a) => a.amount > 0);
  const sb = await supabaseServer();
  const { error } = await sb.rpc("create_event", {
    p_id: eventId, p_group: gid, p_title: title,
    p_kind: EVENT_KINDS.find((k) => k === str(f, "kind")) ?? "other",
    p_default: def, p_due: dateOrNull(str(f, "due_date")),
    p_for_member: UUID.test(forMember) ? forMember : null, p_amounts: amounts,
    p_event_date: dateOrNull(str(f, "event_date")),
    p_place: str(f, "place").slice(0, 120) || null,
    p_note: str(f, "note").slice(0, 500) || null,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  // Guests given: NkapBook makes the plan straight away and opens it.
  const guests = parseGuests(str(f, "guests"));
  if (guests && !(await createPlan(sb, gid, eventId, guests))) redirect(`/app/g/${gid}/money/events/${eventId}/plan`);
  redirect(`/app/g/${gid}/money/events/${eventId}`);
}

const eventPath = (gid: string, eid: string) => `/app/g/${gid}/money/events/${eid}`;

/** A spending line. The receipt photo is uploaded from the browser first (to receipts/<group>/<event>/...). */
export async function addEventExpense(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const label = str(f, "label").slice(0, 120);
  const amount = parseAmount(str(f, "amount"));
  const receipt = str(f, "receipt");
  if (!label || !amount || !UUID.test(eid)) return { error: "invalid" };
  const okReceipt = receipt.startsWith(`${gid}/${eid}/`) && /^[0-9a-f/-]+\.(jpg|png|webp)$/i.test(receipt);
  const sb = await supabaseServer();
  const id = opId(f);
  const { error } = await sb.rpc("add_event_expense", {
    p_id: id, p_event: eid, p_label: label, p_amount: amount, p_method: method(f), p_receipt: okReceipt ? receipt : null,
  });
  if (error) return { error: errorKey(error) };
  await linkPlanItem(sb, eid, str(f, "plan_item_id"), id);
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}

export async function removeEventExpense(gid: string, eid: string, entryId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const reason = str(f, "reason");
  if (reason.length < 3 || !UUID.test(entryId)) return { error: "invalid" };
  const r = await run(gid, [{ type: "reverse", id: opId(f), group_id: gid, reverses: entryId, reason: reason.slice(0, 500) }]);
  revalidatePath(eventPath(gid, eid));
  return r;
}

export async function addEventGift(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const member = str(f, "member_id");
  const description = str(f, "description").slice(0, 200);
  if (!UUID.test(member) || !description || !UUID.test(eid)) return { error: "invalid" };
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  const { error } = await sb.from("event_gifts").insert({
    id: opId(f), group_id: gid, event_id: eid, member_id: member, description, created_by: user?.id ?? null,
  });
  if (error && error.code !== "23505") return { error: errorKey(error) };
  revalidatePath(eventPath(gid, eid));
  return { ok: true };
}

export async function removeEventGift(gid: string, eid: string, giftId: string) {
  if (!UUID.test(giftId)) return;
  const sb = await supabaseServer();
  await sb.from("event_gifts").update({ removed_at: new Date().toISOString() }).eq("id", giftId).eq("group_id", gid);
  revalidatePath(eventPath(gid, eid));
}

const ATTENDANCE = ["present", "absent", "late", "excused"] as const;
export async function setEventAttendance(gid: string, eid: string, memberId: string, status: string) {
  if (!UUID.test(memberId) || !(ATTENDANCE as readonly string[]).includes(status)) return;
  const sb = await supabaseServer();
  await sb.rpc("set_event_attendance", { p_event: eid, p_member: memberId, p_status: status });
  revalidatePath(eventPath(gid, eid));
}

export async function applyEventFines(gid: string, eid: string, fined: string, _p: ActionResult): Promise<ActionResult> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("apply_event_fines", { p_event: eid });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true, message: fined.replace("{n}", String(data ?? 0)) };
}

export async function closeEvent(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const to = str(f, "balance_to") === "carry" ? "carry" : "fund";
  const sb = await supabaseServer();
  const { error } = await sb.rpc("close_event", { p_event: eid, p_balance_to: to });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}

export async function reopenEvent(gid: string, eid: string) {
  const sb = await supabaseServer();
  await sb.rpc("reopen_event", { p_event: eid });
  revalidatePath(`/app/g/${gid}`, "layout");
}

export async function payEvent(gid: string, eventId: string, memberId: string, amount: number, id: string) {
  await run(gid, [{ type: "event_payment", id, event_id: eventId, member_id: memberId, amount, method: "cash" }]);
}

export async function eventPayout(gid: string, eventId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = parseAmount(str(f, "amount"));
  if (!amount) return { error: "invalid" };
  const id = opId(f);
  const r = await run(gid, [{ type: "event_payout", id, event_id: eventId, amount, method: method(f) }]);
  if (r?.ok) await linkPlanItem(await supabaseServer(), eventId, str(f, "plan_item_id"), id);
  return r;
}

/** A planned item that was just bought (or handed over) points at its ledger line, for "planned vs spent". */
async function linkPlanItem(sb: Awaited<ReturnType<typeof supabaseServer>>, eid: string, itemId: string, entryId: string) {
  if (!UUID.test(itemId)) return;
  await sb.from("event_plan_items").update({ spent_entry_id: entryId }).eq("id", itemId).eq("event_id", eid).is("spent_entry_id", null);
  revalidatePath(`/app/g`, "layout");
}

/** Same seed + same key = same id, so sending the share-out twice never records it twice. */
function derivedId(seed: string, key: string) {
  const h = createHash("sha256").update(`${seed}:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function recordShareout(gid: string, seed: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(gid) || !UUID.test(seed) || f.get("handed_over") !== "on") return { error: "invalid" };
  const share = str(f, "share_method") === "equal" ? "equal" : "savings";
  const sb = await supabaseServer();
  const s = await loadShareout(sb, gid, share);
  if (s.rows.length === 0 || s.unpaid.length > 0) return { error: "invalid" };
  const at = new Date().toISOString();
  const how = method(f);
  const ops: Record<string, unknown>[] = [];
  for (const r of s.rows) {
    for (const l of r.loans) {
      ops.push({ type: "loan_repayment", id: derivedId(seed, `loan:${l.loan_id}`), loan_id: l.loan_id, amount: l.amount, method: "other", reason: "Share-out", at });
    }
    if (r.share > 0) {
      ops.push({ type: "fund_withdrawal", id: derivedId(seed, `out:${r.member_id}`), group_id: gid, member_id: r.member_id, amount: r.share, method: how, note: "Share-out", at });
    }
  }
  const { error } = await sb.rpc("record_shareout", { p_id: seed, p_group: gid, p_method: s.method, p_total: s.value, p_members: s.rows.length, p_ops: ops });
  if (error) return { error: errorKey(error), message: error.message };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}
