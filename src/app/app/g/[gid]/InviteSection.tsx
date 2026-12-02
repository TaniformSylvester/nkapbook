import type { SupabaseClient } from "@supabase/supabase-js";
import { CopyButton } from "@/components/CopyButton";
import { fill, type Dict } from "@/i18n";
import { inviteLink } from "@/lib/referral";
import { waLink } from "@/lib/whatsapp";

/** "Invite another njangi": both groups get a free month when the new one subscribes. */
export async function InviteSection({ sb, gid, groupName, t }: { sb: SupabaseClient; gid: string; groupName: string; t: Dict }) {
  const I = t.invite;
  const link = inviteLink(gid);
  const { data } = await sb.rpc("referral_stats", { p_group: gid });
  const stats = (data ?? { joined: 0, rewarded: 0 }) as { joined: number; rewarded: number };
  const text = fill(I.waText, { group: groupName, link });
  return (
    <section className="card stack" id="invite">
      <h2 style={{ margin: 0 }}>{I.title}</h2>
      <p className="small muted" style={{ margin: 0 }}>{I.lead}</p>
      <p className="code small" style={{ margin: 0 }}>{link}</p>
      <a className="btn btn-block" href={waLink(null, text)} target="_blank" rel="noopener">{I.share}</a>
      <CopyButton text={link} label={t.link.copy} done={t.link.copied} />
      {(stats.joined > 0 || stats.rewarded > 0) && (
        <p className="note small" style={{ margin: 0 }}>{fill(I.stats, { joined: stats.joined, rewarded: stats.rewarded })}</p>
      )}
    </section>
  );
}
