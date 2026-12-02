import { PushToggle } from "@/components/PushToggle";
import type { Dict, Lang } from "@/i18n";
import { vapidKeys } from "@/lib/push";

/** "Alerts on this phone" card for officials. Hidden if alerts can't be set up on the server. */
export async function PushSection({ gid, lang, t }: { gid: string; lang: Lang; t: Dict }) {
  let key: string | null = null;
  try {
    key = (await vapidKeys()).public;
  } catch (e) {
    console.error("push keys unavailable", e);
  }
  if (!key) return null;
  return (
    <section className="card stack" id="alerts">
      <h2 style={{ margin: 0 }}>{t.push.title}</h2>
      <p className="small muted" style={{ margin: 0 }}>{t.push.lead}</p>
      <PushToggle publicKey={key} gid={gid} lang={lang} t={t.push} />
    </section>
  );
}
