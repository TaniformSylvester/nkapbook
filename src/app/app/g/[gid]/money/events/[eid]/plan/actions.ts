"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { errorKey, type ActionResult } from "@/lib/actions";
import { buildPlan, isEventKind, ITEMS } from "@/lib/event-templates";
import { parseAmount } from "@/lib/forms";
import { isLang } from "@/i18n";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const planPath = (gid: string, eid: string) => `/app/g/${gid}/money/events/${eid}/plan`;
/** "12", "2.5" or "2,5" -> number; empty or invalid -> null */
const parseQty = (v: string) => {
  const n = Number(v.replace(",", ".").replace(/\s/g, ""));
  return v !== "" && Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : null;
};
/** A price may be 0 or empty (not known yet). */
const parsePrice = (v: string) => (/^[0\s]*$/.test(v) ? 0 : parseAmount(v));
const parseGuests = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 10000 ? n : null;
};

async function ctx(gid: string, eid: string) {
  if (!UUID.test(gid) || !UUID.test(eid)) throw new Error("invalid");
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  return { sb, uid: user?.id ?? null };
}
function done(gid: string, eid: string): ActionResult {
  revalidatePath(planPath(gid, eid));
  revalidatePath(`/app/g/${gid}/money/events/${eid}`);
  return { ok: true };
}

export async function makePlan(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const guests = parseGuests(str(f, "guests"));
  if (!guests) return { error: "invalid" };
  const { sb } = await ctx(gid, eid);
  const [{ data: ev }, { data: g }, { data: prices }, { count }] = await Promise.all([
    sb.from("social_events").select("kind, event_date").eq("id", eid).eq("group_id", gid).maybeSingle(),
    sb.from("groups").select("language").eq("id", gid).maybeSingle(),
    sb.from("group_prices").select("item_key, unit_price").eq("group_id", gid),
    sb.from("event_plan_items").select("id", { count: "exact", head: true }).eq("event_id", eid).is("removed_at", null),
  ]);
  if (!ev) return { error: "notAllowed" };
  if (!count) {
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
  }
  revalidatePath(`/app/g/${gid}/money/events/${eid}`);
  redirect(planPath(gid, eid));
}

export async function savePlanSettings(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const guests = parseGuests(str(f, "guests"));
  const margin = Number(str(f, "margin_pct"));
  if (!guests || !Number.isInteger(margin) || margin < 0 || margin > 50) return { error: "invalid" };
  const { sb } = await ctx(gid, eid);
  const { error } = await sb.from("social_events").update({ guests, margin_pct: margin }).eq("id", eid).eq("group_id", gid);
  if (error) return { error: errorKey(error) };
  return done(gid, eid);
}

/** Quantities follow the number of guests again, for items not yet bought or brought. */
export async function recalcQuantities(gid: string, eid: string) {
  const { sb } = await ctx(gid, eid);
  const { data: ev } = await sb.from("social_events").select("guests").eq("id", eid).maybeSingle();
  const guests = Number(ev?.guests ?? 0);
  if (!guests) return;
  const { data: items } = await sb.from("event_plan_items").select("id, item_key").eq("event_id", eid)
    .is("removed_at", null).is("spent_entry_id", null).is("gift_id", null);
  await Promise.all((items ?? []).filter((i) => i.item_key && ITEMS[i.item_key as string]).map((i) =>
    sb.from("event_plan_items").update({ quantity: ITEMS[i.item_key as string]!.qty(guests) }).eq("id", i.id as string)));
  done(gid, eid);
}

export async function updatePlanItem(gid: string, eid: string, itemId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const quantity = parseQty(str(f, "quantity"));
  const price = parsePrice(str(f, "unit_price"));
  if (quantity === null || price === null || !UUID.test(itemId)) return { error: "invalid" };
  const { sb, uid } = await ctx(gid, eid);
  const { data: item, error } = await sb.from("event_plan_items").update({ quantity, unit_price: price })
    .eq("id", itemId).eq("event_id", eid).select("item_key").maybeSingle();
  if (error || !item) return { error: errorKey(error) };
  if (f.get("save_price") === "on" && item.item_key && price > 0) {
    await sb.from("group_prices").upsert({ group_id: gid, item_key: item.item_key, unit_price: price, updated_by: uid, updated_at: new Date().toISOString() });
  }
  return done(gid, eid);
}

export async function addPlanItem(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const label = str(f, "label").slice(0, 120);
  const quantity = parseQty(str(f, "quantity") || "1");
  const price = parsePrice(str(f, "unit_price"));
  if (!label || quantity === null || price === null) return { error: "invalid" };
  const { sb } = await ctx(gid, eid);
  const { error } = await sb.from("event_plan_items").insert({
    group_id: gid, event_id: eid, label, unit: str(f, "unit").slice(0, 40), quantity, unit_price: price, sort: 1000,
  });
  if (error) return { error: errorKey(error) };
  return done(gid, eid);
}

export async function removePlanItem(gid: string, eid: string, itemId: string) {
  if (!UUID.test(itemId)) return;
  const { sb } = await ctx(gid, eid);
  await sb.from("event_plan_items").update({ removed_at: new Date().toISOString() }).eq("id", itemId).eq("event_id", eid);
  done(gid, eid);
}

/** A member brings the item: it becomes a gift in kind and drops out of the budget. */
export async function bringPlanItem(gid: string, eid: string, itemId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const member = str(f, "member_id");
  if (!UUID.test(member) || !UUID.test(itemId)) return { error: "invalid" };
  const { sb, uid } = await ctx(gid, eid);
  const { data: item } = await sb.from("event_plan_items").select("label, unit, quantity, gift_id").eq("id", itemId).eq("event_id", eid).maybeSingle();
  if (!item) return { error: "notAllowed" };
  if (item.gift_id) return done(gid, eid);
  const qty = Number(item.quantity);
  const description = `${item.label}${qty ? ` (${qty}${item.unit ? ` ${item.unit}` : ""})` : ""}`.slice(0, 200);
  const giftId = randomUUID();
  const { error: e1 } = await sb.from("event_gifts").insert({ id: giftId, group_id: gid, event_id: eid, member_id: member, description, created_by: uid });
  if (e1) return { error: errorKey(e1) };
  const { error: e2 } = await sb.from("event_plan_items").update({ gift_id: giftId }).eq("id", itemId);
  if (e2) return { error: errorKey(e2) };
  return done(gid, eid);
}

export async function unbringPlanItem(gid: string, eid: string, itemId: string) {
  if (!UUID.test(itemId)) return;
  const { sb } = await ctx(gid, eid);
  const { data: item } = await sb.from("event_plan_items").select("gift_id").eq("id", itemId).eq("event_id", eid).maybeSingle();
  if (!item?.gift_id) return;
  await sb.from("event_plan_items").update({ gift_id: null }).eq("id", itemId);
  await sb.from("event_gifts").update({ removed_at: new Date().toISOString() }).eq("id", item.gift_id as string);
  done(gid, eid);
}

/** Ask each active member (not the one the event is for) for the same share. */
export async function askMembers(gid: string, eid: string, amount: number, askedText: string, _p: ActionResult): Promise<ActionResult> {
  if (!Number.isInteger(amount) || amount <= 0) return { error: "invalid" };
  const { sb } = await ctx(gid, eid);
  const { data: ev } = await sb.from("social_events").select("for_member_id").eq("id", eid).maybeSingle();
  const { data: members } = await sb.from("members").select("id").eq("group_id", gid).eq("status", "active");
  const amounts = (members ?? []).filter((m) => m.id !== ev?.for_member_id).map((m) => ({ member_id: m.id, amount }));
  const { data, error } = await sb.rpc("add_event_dues", { p_event: eid, p_amounts: amounts });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true, message: askedText.replace("{n}", String(data ?? 0)) };
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function toggleTask(gid: string, eid: string, taskId: string, isDone: boolean) {
  if (!UUID.test(taskId)) return;
  const { sb } = await ctx(gid, eid);
  await sb.from("event_tasks").update({ done_at: isDone ? new Date().toISOString() : null }).eq("id", taskId).eq("event_id", eid);
  done(gid, eid);
}

export async function updateTask(gid: string, eid: string, taskId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const label = str(f, "label").slice(0, 200);
  const due = str(f, "due_date");
  const member = str(f, "member_id");
  if (!label || !UUID.test(taskId)) return { error: "invalid" };
  const { sb } = await ctx(gid, eid);
  const { error } = await sb.from("event_tasks").update({
    label, due_date: DATE.test(due) ? due : null, member_id: UUID.test(member) ? member : null,
  }).eq("id", taskId).eq("event_id", eid);
  if (error) return { error: errorKey(error) };
  return done(gid, eid);
}

export async function addTask(gid: string, eid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const label = str(f, "label").slice(0, 200);
  const due = str(f, "due_date");
  const member = str(f, "member_id");
  if (!label) return { error: "invalid" };
  const { sb } = await ctx(gid, eid);
  const { error } = await sb.from("event_tasks").insert({
    group_id: gid, event_id: eid, label, due_date: DATE.test(due) ? due : null, member_id: UUID.test(member) ? member : null, sort: 1000,
  });
  if (error) return { error: errorKey(error) };
  return done(gid, eid);
}

export async function removeTask(gid: string, eid: string, taskId: string) {
  if (!UUID.test(taskId)) return;
  const { sb } = await ctx(gid, eid);
  await sb.from("event_tasks").update({ removed_at: new Date().toISOString() }).eq("id", taskId).eq("event_id", eid);
  done(gid, eid);
}

// ---------------------------------------------------------------------------
// The group's price list
// ---------------------------------------------------------------------------
export async function savePrices(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(gid)) return { error: "invalid" };
  const rows: { item_key: string; unit_price: number }[] = [];
  for (const key of Object.keys(ITEMS)) {
    const raw = str(f, `price_${key}`);
    if (raw === "") continue;
    const price = parsePrice(raw);
    if (price === null) return { error: "invalid", field: key };
    rows.push({ item_key: key, unit_price: price });
  }
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (rows.length > 0) {
    const at = new Date().toISOString();
    const { error } = await sb.from("group_prices").upsert(rows.map((r) => ({ ...r, group_id: gid, updated_by: user?.id ?? null, updated_at: at })));
    if (error) return { error: errorKey(error) };
  }
  revalidatePath(`/app/g/${gid}/money/events`, "layout");
  return { ok: true };
}
