import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { CopyButton } from "@/components/CopyButton";
import { getDict, isLang, LANGS } from "@/i18n";
import { getGroupContext } from "@/lib/group";
import type { Snapshot } from "@/lib/offline/types";
import { composeSummary, OWING_MODES, type OwingMode } from "@/lib/summary";
import { waLink } from "@/lib/whatsapp";
import { loadApprovals } from "../SignOff";

export const metadata = { title: "Meeting summary" };

export default async function SummaryPage({ params, searchParams }: {
  params: Promise<{ gid: string; mid: string }>;
  searchParams: Promise<{ o?: string; l?: string }>;
}) {
  const { gid, mid } = await params;
  const sp = await searchParams;
  const { sb, group, lang, t } = await getGroupContext(gid);
  if (!/^[0-9a-f-]{36}$/i.test(mid)) notFound();
  const { data } = await sb.rpc("meeting_snapshot", { p_meeting: mid });
  const s = data as Snapshot | null;
  if (!s || s.meeting.group_id !== gid) notFound();

  const [{ data: acc }, { data: slot }] = await Promise.all([
    sb.from("group_accounts").select("fund_balance").eq("group_id", gid).maybeSingle(),
    sb.from("cycle_slots").select("planned_date, member_id, cycles!inner(status, pot_id)").eq("group_id", gid)
      .eq("cycles.status", "active").is("cycles.pot_id", null).is("meeting_id", null).eq("collected_before", false).order("position").limit(1).maybeSingle(),
  ]);
  let next: { date: string; name: string | null } | null = null;
  if (slot?.planned_date && (slot.planned_date as string) > s.meeting.date) {
    const { data: who } = await sb.from("members").select("name").eq("id", slot.member_id as string).maybeSingle();
    next = { date: slot.planned_date as string, name: (who?.name as string | undefined) ?? null };
  }

  const { data: openEvents } = await sb.from("social_events").select("id, title, event_date, place")
    .eq("group_id", gid).is("closed_at", null).order("created_at").limit(5);
  const { data: evBal } = (openEvents ?? []).length > 0
    ? await sb.from("event_balances").select("event_id, member_name, due, paid").in("event_id", (openEvents ?? []).map((e) => e.id as string))
    : { data: [] as { event_id: string; member_name: string; due: number; paid: number }[] };
  const events = (openEvents ?? []).map((e) => {
    const b = (evBal ?? []).filter((x) => x.event_id === e.id);
    return {
      title: e.title as string, date: (e.event_date as string | null) ?? null, place: (e.place as string | null) ?? null,
      due: b.reduce((a, x) => a + Number(x.due), 0), paid: b.reduce((a, x) => a + Number(x.paid), 0),
      owers: b.map((x) => ({ name: x.member_name as string, amount: Number(x.due) - Number(x.paid) })),
    };
  // Past events with nothing left to pay don't need a line in the meeting message.
  }).filter((e) => (e.date && e.date >= s.meeting.date) || e.owers.some((o) => o.amount > 0));
  const approved = (await loadApprovals(sb, mid)).filter((a) => !a.changed_after).map((a) => a.name);
  const owing: OwingMode = OWING_MODES.includes(sp.o as OwingMode) ? (sp.o as OwingMode) : "names";
  const msgLang = isLang(sp.l) ? sp.l : group.language;
  const text = composeSummary(msgLang, { group: group.name, currency: group.currency, snapshot: s, fund: Number(acc?.fund_balance ?? 0), next, approvedBy: approved, events }, owing);
  const S = t.summary;
  const href = (o: OwingMode, l: string) => `/app/g/${gid}/meetings/${mid}/summary?o=${o}&l=${l}`;

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/meetings/${mid}`} title={S.title} sub={group.name} />
      <main className="wrap stack">
        <p className="muted" style={{ margin: 0 }}>{S.lead}</p>
        <div className="field">
          <span className="label" id="owing-label">{S.owingLabel}</span>
          <div className="segmented" role="group" aria-labelledby="owing-label">
            {OWING_MODES.map((o) => (
              <Link key={o} href={href(o, msgLang)} aria-current={o === owing ? "true" : undefined} replace scroll={false}>{S.owing[o]}</Link>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="label" id="lang-label">{S.language}</span>
          <div className="segmented" role="group" aria-labelledby="lang-label">
            {LANGS.map((l) => (
              <Link key={l} href={href(owing, l)} aria-current={l === msgLang ? "true" : undefined} replace scroll={false}>{getDict(l).lang[l]}</Link>
            ))}
          </div>
        </div>
        <section className="card stack" aria-label={S.preview}>
          <pre className="wa-preview">{text}</pre>
        </section>
        <a className="btn btn-block" href={waLink(null, text)} target="_blank" rel="noopener">{S.send}</a>
        <p className="small muted" style={{ margin: 0 }}>{S.hint}</p>
        <CopyButton text={text} label={t.link.copy} done={t.link.copied} />
      </main>
    </>
  );
}
