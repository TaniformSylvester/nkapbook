"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseAmount } from "@/lib/forms";
import { clientIp } from "@/lib/client-ip";
import { supabaseAdmin } from "@/lib/supabase/admin";

const TOKEN = /^[A-Za-z0-9_-]{40,64}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export async function confirmPayout(token: string, entryId: string) {
  if (!TOKEN.test(token) || !UUID.test(entryId)) return;
  await supabaseAdmin().rpc("confirm_payout", { p_token: token, p_entry: entryId, p_ip: await clientIp() });
  revalidatePath(`/m/${token}`);
}

const CLAIM_METHODS = ["mtn_momo", "orange_money", "bank"];

/** "I've paid by MoMo": the member reports a payment; an official confirms it before it counts. */
export async function claimPayment(token: string, form: FormData) {
  if (!TOKEN.test(token)) return;
  const amount = parseAmount(String(form.get("amount") ?? ""));
  const method = String(form.get("method") ?? "");
  const reference = String(form.get("reference") ?? "").trim().slice(0, 64);
  let result = "invalid";
  if (amount && CLAIM_METHODS.includes(method) && reference.length >= 4) {
    const { data, error } = await supabaseAdmin().rpc("claim_payment", {
      p_token: token, p_amount: amount, p_method: method, p_ref: reference, p_ip: await clientIp(),
    });
    result = error ? "error" : data === "not_found" ? "error" : String(data);
  }
  revalidatePath(`/m/${token}`);
  redirect(`/m/${token}?claim=${encodeURIComponent(result)}#paid`);
}
