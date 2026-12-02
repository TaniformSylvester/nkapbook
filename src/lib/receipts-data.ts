import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Lang } from "@/i18n";
import { SITE_URL } from "@/lib/env";
import type { Snapshot } from "@/lib/offline/types";
import type { Group } from "@/lib/types";
import { composeReceipt, hasReceipt, receiptFrom } from "./receipts";

export type ReceiptRow = { member_id: string; name: string; phone: string | null; text: string; sent_at: string | null };

/** One receipt per member who paid (or was paid) at this meeting, with whether it was already sent. */
export async function loadReceiptRows(sb: SupabaseClient, group: Group, mid: string, lang: Lang, withLink: boolean): Promise<{ date: string; rows: ReceiptRow[] } | null> {
  const { data } = await sb.rpc("meeting_snapshot", { p_meeting: mid });
  const s = data as Snapshot | null;
  if (!s || s.meeting.group_id !== group.id) return null;
  const [{ data: members }, { data: links }, { data: sent }] = await Promise.all([
    sb.from("members").select("id, phone").eq("group_id", group.id),
    withLink ? sb.from("member_links").select("member_id, token").eq("group_id", group.id).is("revoked_at", null) : Promise.resolve({ data: [] }),
    sb.from("receipt_log").select("member_id, sent_at").eq("meeting_id", mid).order("sent_at"),
  ]);
  const phone = new Map((members ?? []).map((m) => [m.id as string, (m.phone as string | null) ?? null]));
  const token = new Map((links ?? []).map((l) => [l.member_id as string, l.token as string]));
  const sentAt = new Map((sent ?? []).map((x) => [x.member_id as string, x.sent_at as string]));
  const payout = new Map<string, number>();
  for (const c of s.collectors) for (const p of c.payouts) if (!p.reversed) payout.set(c.member_id, (payout.get(c.member_id) ?? 0) + p.amount);

  const rows: ReceiptRow[] = [];
  for (const m of s.members) {
    const r = receiptFrom(m, payout.get(m.id) ?? 0);
    if (!hasReceipt(r)) continue;
    const t = token.get(m.id);
    rows.push({
      member_id: m.id, name: m.name, phone: phone.get(m.id) ?? null, sent_at: sentAt.get(m.id) ?? null,
      text: composeReceipt(lang, { name: m.name, group: group.name, date: s.meeting.date, currency: group.currency, ...r, url: t ? `${SITE_URL}/m/${t}` : null }),
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { date: s.meeting.date, rows };
}
