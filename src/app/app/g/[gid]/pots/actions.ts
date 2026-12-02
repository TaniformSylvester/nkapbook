"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { errorKey, type ActionResult } from "@/lib/actions";
import { parseAmount } from "@/lib/forms";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const collectors = (f: FormData) => Math.min(10, Math.max(1, Number(f.get("collectors")) || 1));

export async function createPot(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const name = str(f, "name").slice(0, 40);
  const amount = parseAmount(str(f, "amount"));
  if (!UUID.test(gid) || !name || !amount) return { error: "invalid" };
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  const { data, error } = await sb.from("pots")
    .insert({ group_id: gid, name, contribution_per_hand: amount, collectors_per_meeting: collectors(f), created_by: auth.user?.id })
    .select("id").single();
  if (error || !data) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  redirect(`/app/g/${gid}/pots/${data.id}`);
}

/** Saves the pot's settings and who is in it, with how many hands. */
export async function savePot(gid: string, pid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const name = str(f, "name").slice(0, 40);
  const amount = parseAmount(str(f, "amount"));
  if (!UUID.test(gid) || !UUID.test(pid) || !name || !amount) return { error: "invalid" };
  const rows = f.getAll("member").map(String).filter((id) => UUID.test(id) && f.get(`in_${id}`) === "on")
    .map((id) => ({ pot_id: pid, group_id: gid, member_id: id, hands: Math.min(10, Math.max(1, Number(f.get(`hands_${id}`)) || 1)) }));
  const sb = await supabaseServer();
  const { data, error } = await sb.from("pots").update({ name, contribution_per_hand: amount, collectors_per_meeting: collectors(f) })
    .eq("id", pid).eq("group_id", gid).select("id");
  if (error) return { error: errorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  const del = await sb.from("pot_members").delete().eq("pot_id", pid);
  if (del.error) return { error: errorKey(del.error) };
  if (rows.length) {
    const ins = await sb.from("pot_members").insert(rows);
    if (ins.error) return { error: errorKey(ins.error) };
  }
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}

export async function closePot(gid: string, pid: string) {
  if (!UUID.test(gid) || !UUID.test(pid)) return;
  const sb = await supabaseServer();
  await sb.from("pots").update({ status: "closed" }).eq("id", pid).eq("group_id", gid);
  revalidatePath(`/app/g/${gid}`, "layout");
  redirect(`/app/g/${gid}/settings#pots`);
}
