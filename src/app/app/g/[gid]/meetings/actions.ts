"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { errorKey, type ActionResult } from "@/lib/actions";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

export async function openMeeting(gid: string, _prev: ActionResult, form: FormData): Promise<ActionResult> {
  const date = String(form.get("date") ?? "");
  if (!UUID.test(gid) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "invalid" };
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("open_meeting", { p_group: gid, p_date: date });
  if (error || !data) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  redirect(`/app/g/${gid}/meetings/${data as string}`);
}

function readOrder(form: FormData) {
  try {
    const v = JSON.parse(String(form.get("order") ?? "null"));
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export async function saveCycle(gid: string, cycleId: string | null, potId: string | null, _prev: ActionResult, form: FormData): Promise<ActionResult> {
  const m = form.get("method");
  const method = m === "manual" ? "manual" : m === "bidding" ? "bidding" : "draw";
  const first = String(form.get("first_date") ?? "");
  const witness = String(form.get("witness") ?? "").slice(0, 500) || null;
  const order = method === "manual" ? readOrder(form) : null;
  if (!UUID.test(gid) || (cycleId && !UUID.test(cycleId)) || (potId && !UUID.test(potId)) || !/^\d{4}-\d{2}-\d{2}$/.test(first)) return { error: "invalid" };
  if (method === "manual" && !order) return { error: "invalid" };
  const sb = await supabaseServer();
  const { error } = cycleId
    ? await sb.rpc("reorder_cycle", { p_cycle: cycleId, p_method: method, p_first_date: first, p_order: order, p_witness: witness })
    : await sb.rpc("create_cycle", { p_group: gid, p_method: method, p_first_date: first, p_order: order, p_witness: witness, p_pot: potId });
  if (error) return { error: errorKey(error), message: error.message };
  revalidatePath(`/app/g/${gid}`, "layout");
  redirect(`/app/g/${gid}/cycle${potId ? `?pot=${potId}` : ""}`);
}

export async function startCycle(gid: string, cycleId: string) {
  const sb = await supabaseServer();
  await sb.rpc("start_cycle", { p_cycle: cycleId });
  revalidatePath(`/app/g/${gid}`, "layout");
}

export async function completeCycle(gid: string, cycleId: string) {
  const sb = await supabaseServer();
  await sb.rpc("complete_cycle", { p_cycle: cycleId });
  revalidatePath(`/app/g/${gid}`, "layout");
}

/** Turns already collected in the notebook before the group moved to NkapBook. */
export async function setCollectedBefore(gid: string, cycleId: string, form: FormData) {
  const n = Number(form.get("count"));
  if (!Number.isInteger(n) || n < 0) return;
  const sb = await supabaseServer();
  await sb.rpc("set_collected_before", { p_cycle: cycleId, p_count: n });
  revalidatePath(`/app/g/${gid}`, "layout");
}

/** Bidding njangi: the winner of today's bid collects (pot minus bid; the bid goes to the savings fund). */
export async function recordBid(gid: string, mid: string, potId: string | null, member: string, amount: number): Promise<string | null> {
  if (!UUID.test(gid) || !UUID.test(mid) || !UUID.test(member) || (potId && !UUID.test(potId)) || !Number.isInteger(amount) || amount < 0) return "invalid";
  const sb = await supabaseServer();
  const { error } = await sb.rpc("record_bid", { p_meeting: mid, p_member: member, p_amount: amount, p_pot: potId });
  revalidatePath(`/app/g/${gid}/meetings/${mid}`);
  return error ? error.message : null;
}

export async function cancelBid(gid: string, mid: string, slotId: string): Promise<string | null> {
  if (!UUID.test(gid) || !UUID.test(mid) || !UUID.test(slotId)) return "invalid";
  const sb = await supabaseServer();
  const { error } = await sb.rpc("cancel_bid", { p_slot: slotId });
  revalidatePath(`/app/g/${gid}/meetings/${mid}`);
  return error ? error.message : null;
}

/** An official saw the collector receive the money: confirm the payout for them ("witnessed"). */
export async function witnessPayout(gid: string, mid: string, entryId: string): Promise<string | null> {
  if (!UUID.test(gid) || !UUID.test(mid) || !UUID.test(entryId)) return "invalid";
  const sb = await supabaseServer();
  const { error } = await sb.rpc("witness_payout", { p_entry: entryId });
  revalidatePath(`/app/g/${gid}`, "layout");
  return error ? error.message : null;
}

/** Digital sign-off of a closed meeting, in the signed-in official's name. */
export async function approveMeeting(gid: string, mid: string) {
  if (!UUID.test(gid) || !UUID.test(mid)) return;
  const sb = await supabaseServer();
  await sb.rpc("approve_meeting", { p_meeting: mid });
  revalidatePath(`/app/g/${gid}/meetings/${mid}`);
}
