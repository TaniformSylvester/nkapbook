import type { SupabaseClient } from "@supabase/supabase-js";
import { fill, type Dict, type Lang } from "@/i18n";
import { fmtDate } from "@/lib/dates";
import { approveMeeting } from "../actions";

export type Approval = { member_id: string; name: string; role: keyof Dict["roles"]; approved_by: string; approved_at: string; changed_after: boolean };

export async function loadApprovals(sb: SupabaseClient, mid: string): Promise<Approval[]> {
  const { data } = await sb.from("meeting_approval_status").select("member_id, name, role, approved_by, approved_at, changed_after").eq("meeting_id", mid).order("approved_at");
  return (data ?? []) as Approval[];
}

/** Closed meeting: officials approve the records in their own name (the digital signature). */
export async function SignOff({ sb, gid, mid, userId, lang, t }: { sb: SupabaseClient; gid: string; mid: string; userId: string; lang: Lang; t: Dict }) {
  const S = t.signoff;
  const approvals = await loadApprovals(sb, mid);
  const mine = approvals.find((a) => a.approved_by === userId);
  const when = (d: string) => fmtDate(lang, d, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="card stack no-print" style={{ marginTop: 16 }} id="signoff">
      <h2 style={{ margin: 0 }}>{S.title}</h2>
      <p className="small muted" style={{ margin: 0 }}>{S.lead}</p>
      {approvals.length > 0 && (
        <ul className="list">
          {approvals.map((a) => (
            <li key={a.member_id} className="row">
              <span className="row-main">
                <span className="row-title">{a.changed_after ? "⚠️" : "✓"} {a.name} · {t.roles[a.role]}</span>
                <span className="row-sub">{a.changed_after ? fill(S.changed, { date: when(a.approved_at) }) : fill(S.approvedOn, { date: when(a.approved_at) })}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {(!mine || mine.changed_after) && (
        <form action={approveMeeting.bind(null, gid, mid)}>
          <button className="btn btn-block">{mine ? S.approveAgain : S.approve}</button>
        </form>
      )}
    </section>
  );
}
