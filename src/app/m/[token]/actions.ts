"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { fill, getDict, isLang } from "@/i18n";
import { parseAmount } from "@/lib/forms";
import { formatMoney } from "@/lib/money";
import { notifyOfficials } from "@/lib/push";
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
    if (result === "ok") after(() => alertOfficials(token, amount, method, reference));
  }
  revalidatePath(`/m/${token}`);
  redirect(`/m/${token}?claim=${encodeURIComponent(result)}#paid`);
}

/** Tells the group's officials on their phones (if they turned alerts on). */
async function alertOfficials(token: string, amount: number, method: string, reference: string) {
  const sb = supabaseAdmin();
  const { data: link } = await sb.from("member_links").select("member_id").eq("token", token).is("revoked_at", null).maybeSingle();
  if (!link) return;
  const { data: m } = await sb.from("members").select("name, group_id, groups(language, currency)").eq("id", link.member_id).maybeSingle();
  const g = m?.groups as unknown as { language: string; currency: string } | null;
  if (!m || !g) return;
  const lang = isLang(g.language) ? g.language : "en";
  const d = getDict(lang);
  await notifyOfficials(m.group_id as string, {
    title: fill(d.push.claimTitle, { name: m.name as string, amount: formatMoney(amount, lang, g.currency) }),
    body: fill(d.push.claimBody, { method: d.methods[method as keyof typeof d.methods] ?? method, ref: reference }),
    url: `/app/g/${m.group_id}/claims`,
    tag: "nk-claim",
  });
}
