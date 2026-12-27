"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { errorKey, type ActionResult } from "@/lib/actions";
import { parseAmount } from "@/lib/forms";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Confirm (the money arrived) or turn down a payment a member reported on their link. Bank payments are confirmed with matchDeposit. */
export async function decideClaim(gid: string, claimId: string, accept: boolean) {
  if (!UUID.test(gid) || !UUID.test(claimId)) return;
  const sb = await supabaseServer();
  await sb.rpc("decide_claim", { p_claim: claimId, p_accept: accept });
  revalidatePath(`/app/g/${gid}`, "layout");
}

/** A deposit an official saw in the group's own account. */
export async function addDeposit(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = parseAmount(str(f, "amount"));
  const day = str(f, "deposited_on");
  if (!UUID.test(gid) || !amount || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "invalid" };
  const sb = await supabaseServer();
  const { error } = await sb.from("bank_deposits").insert({
    id: UUID.test(str(f, "op_id")) ? str(f, "op_id") : randomUUID(), group_id: gid, amount, deposited_on: day,
    reference: str(f, "reference").slice(0, 64) || null, depositor: str(f, "depositor").slice(0, 120) || null,
  });
  // the same form sent twice is saved once; the same slip number twice is a mistake to show
  if (error && !(error.code === "23505" && /bank_deposits_pkey/.test(error.message))) {
    return { error: error.code === "23505" ? "depositTwice" : errorKey(error) };
  }
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}

/** Use a deposit to confirm a member's report, or to record it for the member chosen in the form. */
export async function matchDeposit(gid: string, depositId: string, claimId: string | null, f: FormData) {
  const member = str(f, "member_id");
  if (!UUID.test(gid) || !UUID.test(depositId) || (claimId ? !UUID.test(claimId) : !UUID.test(member))) return;
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("match_deposit", { p_deposit: depositId, p_claim: claimId, p_member: claimId ? null : member });
  revalidatePath(`/app/g/${gid}`, "layout");
  redirect(`/app/g/${gid}/claims?r=${error ? "error" : encodeURIComponent(String(data))}`);
}

export async function removeDeposit(gid: string, depositId: string) {
  if (!UUID.test(gid) || !UUID.test(depositId)) return;
  const sb = await supabaseServer();
  await sb.from("bank_deposits").delete().eq("id", depositId).eq("group_id", gid);
  revalidatePath(`/app/g/${gid}`, "layout");
}
