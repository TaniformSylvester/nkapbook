"use server";
import { getDict, isLang } from "@/i18n";
import { notifyOfficials } from "@/lib/push";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
type Sub = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

export async function savePush(sub: Sub): Promise<boolean> {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return false;
  const sb = await supabaseServer();
  const { error } = await sb.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth });
  return !error;
}

export async function removePush(endpoint: string): Promise<void> {
  if (typeof endpoint !== "string" || !endpoint) return;
  const sb = await supabaseServer();
  await sb.rpc("remove_push_subscription", { p_endpoint: endpoint });
}

/** Sends a test alert to the signed-in official's own phones for this group. */
export async function testPush(gid: string, lang: string): Promise<number> {
  if (!UUID.test(gid)) return 0;
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return 0;
  const t = getDict(isLang(lang) ? lang : "en").push;
  const r = await notifyOfficials(gid, { title: t.testTitle, body: t.testBody, url: `/app/g/${gid}`, tag: "nk-test" }, data.user.id);
  return r.sent;
}
