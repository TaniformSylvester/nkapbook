import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeShareout, type OpenLoan, type Saver, type ShareMethod } from "./shareout";

type Entry = { member_id: string; kind: "fund_deposit" | "fund_withdrawal"; net: number };

/** Everything the share-out needs, read with the official's own access (row security applies). */
export async function loadShareout(sb: SupabaseClient, gid: string, method: ShareMethod) {
  const { data: last } = await sb.from("fund_shareouts").select("id, done_at, total, members, method")
    .eq("group_id", gid).order("done_at", { ascending: false }).limit(1).maybeSingle();
  const since = (last?.done_at as string | undefined) ?? null;

  // Each member's savings since the last share-out (deposits minus their own withdrawals).
  const entries: Entry[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from("ledger_net").select("member_id, kind, net").eq("group_id", gid).eq("account", "fund")
      .in("kind", ["fund_deposit", "fund_withdrawal"]).not("member_id", "is", null);
    if (since) q = q.gt("recorded_at", since);
    const { data, error } = await q.order("recorded_at").range(from, from + 999);
    if (error) throw error;
    entries.push(...((data ?? []) as Entry[]));
    if (!data || data.length < 1000) break;
  }
  const saved = new Map<string, number>();
  for (const e of entries) saved.set(e.member_id, (saved.get(e.member_id) ?? 0) + (e.kind === "fund_deposit" ? Number(e.net) : -Number(e.net)));

  const [{ data: members }, { data: loans }, { data: acc }] = await Promise.all([
    sb.from("members").select("id, name").eq("group_id", gid),
    sb.from("loan_balances").select("id, member_id, member_name, balance").eq("group_id", gid).eq("status", "active").gt("balance", 0),
    sb.from("group_accounts").select("fund_balance").eq("group_id", gid).maybeSingle(),
  ]);
  const savers: Saver[] = (members ?? []).map((m) => ({ member_id: m.id as string, name: m.name as string, savings: saved.get(m.id as string) ?? 0 }));
  const open: OpenLoan[] = (loans ?? []).map((l) => ({ loan_id: l.id as string, member_id: l.member_id as string, name: l.member_name as string, balance: Number(l.balance) }));
  const result = computeShareout({ savers, loans: open, cash: Number(acc?.fund_balance ?? 0), method });
  return { ...result, last: last ? { done_at: last.done_at as string, total: Number(last.total), members: Number(last.members) } : null };
}
