"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { fill, getDict, isLang } from "@/i18n";
import { parseAmount } from "@/lib/forms";
import { formatMoney } from "@/lib/money";
import { notifyOfficials } from "@/lib/push";
import { clientIp } from "@/lib/client-ip";
import { imageType, MAX_SLIP_BYTES } from "@/lib/slip-photo";
import { supabaseAdmin } from "@/lib/supabase/admin";

const TOKEN = /^[A-Za-z0-9_-]{40,64}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export async function confirmPayout(token: string, entryId: string) {
  if (!TOKEN.test(token) || !UUID.test(entryId)) return;
  await supabaseAdmin().rpc("confirm_payout", { p_token: token, p_entry: entryId, p_ip: await clientIp() });
  revalidatePath(`/m/${token}`);
}

const CLAIM_METHODS = ["mtn_momo", "orange_money", "bank"];

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

/** Keep the photo of a deposit slip where only the group's officials can open it. The report stands without it. */
async function saveSlip(file: File, groupId: string, claimId: string): Promise<boolean> {
  if (file.size === 0 || file.size > MAX_SLIP_BYTES) return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageType(bytes);
  if (!type) return false;
  const sb = supabaseAdmin();
  const path = `${groupId}/${claimId}.${type.ext}`;
  const { error } = await sb.storage.from("slips").upload(path, bytes, { contentType: type.mime });
  if (error) {
    console.error("slip photo upload failed", error);
    return false;
  }
  const { error: e2 } = await sb.from("payment_claims").update({ photo_path: path }).eq("id", claimId);
  return !e2;
}

/** "I've paid by MoMo": the member reports a payment; an official confirms it before it counts. */
export async function claimPayment(token: string, form: FormData) {
  if (!TOKEN.test(token)) return;
  const amount = parseAmount(String(form.get("amount") ?? ""));
  const method = String(form.get("method") ?? "");
  const reference = String(form.get("reference") ?? "").trim().slice(0, 64);
  let result = "invalid";
  if (amount && CLAIM_METHODS.includes(method) && reference.length >= 4) {
    const sb = supabaseAdmin();
    if (method === "bank") {
      const day = String(form.get("paid_on") ?? "");
      const { data, error } = await sb.rpc("claim_bank_payment", {
        p_token: token, p_amount: amount, p_ref: reference, p_paid_on: isDay(day) ? day : null,
        p_branch: String(form.get("branch") ?? "").slice(0, 80), p_ip: await clientIp(),
      });
      const r = data as { result: string; claim_id?: string; group_id?: string } | null;
      result = error || !r ? "error" : r.result;
      const photo = form.get("photo");
      if (result === "ok" && photo instanceof File && photo.size > 0 && !(await saveSlip(photo, r!.group_id!, r!.claim_id!))) result = "no_photo";
    } else {
      const { data, error } = await sb.rpc("claim_payment", {
        p_token: token, p_amount: amount, p_method: method, p_ref: reference, p_ip: await clientIp(),
      });
      result = error ? "error" : String(data);
    }
    if (result === "not_found") result = "error";
    if (result === "ok" || result === "no_photo") after(() => alertOfficials(token, amount, method, reference));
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
