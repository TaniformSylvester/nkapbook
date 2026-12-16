// Builds an event's plan (items and jobs) from its template, the number of guests and the group's prices.
// Server only. Called from server actions after they have checked their input; RLS still decides who may write.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isLang } from "@/i18n";
import { errorKey, type ActionResult } from "@/lib/actions";
import { buildPlan, isEventKind } from "@/lib/event-templates";

export const parseGuests = (v: string) => {
  const n = Number(v.trim());
  return v.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 10000 ? n : null;
};

/** Makes the plan unless the event already has one. Returns an error result, or null when done. */
export async function createPlan(sb: SupabaseClient, gid: string, eid: string, guests: number): Promise<ActionResult> {
  const [{ data: ev }, { data: g }, { data: prices }, { count }] = await Promise.all([
    sb.from("social_events").select("kind, event_date").eq("id", eid).eq("group_id", gid).maybeSingle(),
    sb.from("groups").select("language").eq("id", gid).maybeSingle(),
    sb.from("group_prices").select("item_key, unit_price").eq("group_id", gid),
    sb.from("event_plan_items").select("id", { count: "exact", head: true }).eq("event_id", eid).is("removed_at", null),
  ]);
  if (!ev) return { error: "notAllowed" };
  if (count) return null;
  const kind = isEventKind(ev.kind) ? ev.kind : "other";
  const lang = isLang(g?.language) ? g.language : "en";
  const priceOf = Object.fromEntries((prices ?? []).map((p) => [p.item_key as string, Number(p.unit_price)]));
  const plan = buildPlan(kind, guests, lang, priceOf, (ev.event_date as string | null) ?? null);
  const { error: e1 } = await sb.from("social_events").update({ guests }).eq("id", eid);
  if (e1) return { error: errorKey(e1) };
  const { error: e2 } = await sb.from("event_plan_items").insert(plan.items.map((i) => ({ ...i, group_id: gid, event_id: eid })));
  if (e2) return { error: errorKey(e2) };
  const { error: e3 } = await sb.from("event_tasks").insert(plan.tasks.map((x) => ({ ...x, group_id: gid, event_id: eid })));
  if (e3) return { error: errorKey(e3) };
  return null;
}
