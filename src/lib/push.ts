import "server-only";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { SUPPORT_EMAIL } from "@/lib/site";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type PushMessage = { title: string; body: string; url: string; tag?: string };
type Vapid = { public: string; private: string };

let cached: Vapid | null = null;

/** The server's signing keys: created and stored the first time they are needed. */
export async function vapidKeys(): Promise<Vapid> {
  if (cached) return cached;
  const sb = supabaseAdmin();
  const { data } = await sb.rpc("vapid_keys");
  if (data?.public) return (cached = data as Vapid);
  const k = generateVAPIDKeys();
  const { data: saved, error } = await sb.rpc("set_vapid_keys", { p_public: k.publicKey, p_private: k.privateKey });
  if (error || !saved?.public) throw error ?? new Error("could not save push keys");
  return (cached = saved as Vapid);
}

/** Sends a phone notification to the group's officials (or one user). Never throws: alerts are a bonus. */
export async function notifyOfficials(groupId: string, msg: PushMessage, onlyUser?: string): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  try {
    const sb = supabaseAdmin();
    const { data: targets } = await sb.rpc("push_targets", { p_group: groupId, p_user: onlyUser ?? null });
    if (!targets?.length) return { sent, failed };
    const keys = await vapidKeys();
    const payload = JSON.stringify(msg);
    await Promise.all((targets as { endpoint: string; p256dh: string; auth: string }[]).map(async (t) => {
      try {
        await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
          vapidDetails: { subject: `mailto:${SUPPORT_EMAIL}`, publicKey: keys.public, privateKey: keys.private },
          TTL: 24 * 3600,
          timeout: 10_000,
          urgency: "high",
        });
        sent++;
      } catch (e) {
        failed++;
        const code = (e as { statusCode?: number }).statusCode;
        // the phone unsubscribed or the app was removed: forget it
        if (code === 404 || code === 410) await sb.rpc("drop_push_subscription", { p_endpoint: t.endpoint });
        else console.error("push failed", code ?? (e as Error).message);
      }
    }));
  } catch (e) {
    console.error("push alerts unavailable", e);
  }
  return { sent, failed };
}
