import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { fill } from "@/i18n";
import { getGroupContext } from "@/lib/group";
import { nextMeetingDate } from "@/lib/schedule";
import type { Member } from "@/lib/types";
import { completeCycle, saveCycle, setCollectedBefore, startCycle } from "../meetings/actions";
import { CycleForm, type Hand } from "./CycleForm";

type Cycle = { id: string; number: number; status: "draft" | "active" | "completed"; order_method: string; first_date: string };
type Slot = { id: string; position: number; member_id: string; hand_no: number; planned_date: string; meeting_id: string | null; collected_before: boolean };
type Draw = { id: string; seed: string; drawn_at: string; drawn_by: string | null; witness_note: string | null };

export default async function CyclePage({ params, searchParams }: { params: Promise<{ gid: string }>; searchParams: Promise<{ pot?: string }> }) {
  const { gid } = await params;
  const potParam = (await searchParams).pot;
  const { sb, group, lang, t } = await getGroupContext(gid);
  const c = t.cycle;
  const { data: pots } = await sb.from("pots").select("id, name, collectors_per_meeting").eq("group_id", gid).eq("status", "active").order("created_at");
  const pot = (pots ?? []).find((p) => p.id === potParam) ?? null;
  const potId = (pot?.id as string | undefined) ?? null;
  let cycleQ = sb.from("cycles").select("*").eq("group_id", gid).in("status", ["draft", "active"]);
  cycleQ = potId ? cycleQ.eq("pot_id", potId) : cycleQ.is("pot_id", null);
  const [{ data: cycle }, { data: members }, { data: potHands }] = await Promise.all([
    cycleQ.maybeSingle<Cycle>(),
    sb.from("members").select("*").eq("group_id", gid).order("name").returns<Member[]>(),
    potId ? sb.from("pot_members").select("member_id, hands").eq("pot_id", potId) : Promise.resolve({ data: null }),
  ]);
  const handsIn = potHands ? new Map(potHands.map((h) => [h.member_id as string, h.hands as number])) : null;
  const byId = new Map((members ?? []).map((m) => [m.id, m]));
  const [{ data: slots }, { data: draws }] = cycle
    ? await Promise.all([
        sb.from("cycle_slots").select("*").eq("cycle_id", cycle.id).order("position").returns<Slot[]>(),
        sb.from("cycle_draws").select("id, seed, drawn_at, drawn_by, witness_note").eq("cycle_id", cycle.id).order("drawn_at", { ascending: false }).returns<Draw[]>(),
      ])
    : [{ data: [] as Slot[] }, { data: [] as Draw[] }];

  // in an extra pot, only its members, with the hands they hold in that pot
  const active = (members ?? []).filter((m) => m.status === "active" && (!handsIn || handsIn.has(m.id)))
    .map((m) => (handsIn ? { ...m, hands: handsIn.get(m.id)! } : m));
  const allHands: Hand[] = active.flatMap((m) => Array.from({ length: m.hands }, (_, i) => ({ member_id: m.id, name: m.name, hand_no: i + 1, hands: m.hands })));
  const currentOrder: Hand[] = (slots ?? []).map((s) => {
    const m = byId.get(s.member_id);
    return { member_id: s.member_id, name: m?.name ?? "?", hand_no: s.hand_no, hands: handsIn?.get(s.member_id) ?? m?.hands ?? 1 };
  });
  const firstDate = cycle?.first_date ?? nextMeetingDate(group, new Date().toISOString().slice(0, 10));
  const fmt = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString(lang === "fr" ? "fr-CM" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const whoName = (uid: string | null) => (members ?? []).find((m) => m.user_id === uid)?.name ?? "—";
  const nextPos = (slots ?? []).find((s) => !s.meeting_id && !s.collected_before)?.position;
  const before = (slots ?? []).filter((s) => s.collected_before).length;
  const canMarkBefore = (slots ?? []).length > 0 && !(slots ?? []).some((s) => s.meeting_id);
  const formT = { cycle: t.cycle, errors: t.errors };

  return (
    <>
      <AppHeader lang={lang} t={t} back={`/app/g/${gid}/meetings`} title={c.title} sub={group.name} />
      <main className="wrap stack">
        {(pots ?? []).length > 0 && (
          <nav className="segmented" aria-label={t.pots.title}>
            <Link href={`/app/g/${gid}/cycle`} aria-current={!potId ? "true" : undefined} replace>{t.pots.main}</Link>
            {(pots ?? []).map((p) => (
              <Link key={p.id as string} href={`/app/g/${gid}/cycle?pot=${p.id}`} aria-current={p.id === potId ? "true" : undefined} replace>{p.name as string}</Link>
            ))}
          </nav>
        )}
        {!cycle ? (
          active.length === 0 ? (
            <p className="card">{c.noMembers}</p>
          ) : (
            <div className="card stack">
              <p>{c.none}</p>
              <CycleForm t={formT} hands={allHands} firstDate={firstDate} action={saveCycle.bind(null, gid, null, potId)} />
            </div>
          )
        ) : (
          <>
            <p>
              <span className={`chip${cycle.status === "draft" ? " chip-muted" : ""}`}>{cycle.status === "draft" ? c.draft : c.active}</span>
            </p>
            {draws && draws[0] && (
              <div className="card stack">
                <p className="small">
                  <strong>{fill(c.drawRecord, { date: fmt(draws[0].drawn_at), who: whoName(draws[0].drawn_by) })}</strong>
                  {draws[0].witness_note && <><br />“{draws[0].witness_note}”</>}
                </p>
                <p className="small muted">{c.drawCode.split("{seed}")[0]}<span className="code">{draws[0].seed}</span><br />{c.drawCodeHint}</p>
                {draws.length > 1 && (
                  <details>
                    <summary className="btn-link">{c.history} ({draws.length})</summary>
                    <ul className="small">
                      {draws.map((d) => <li key={d.id}>{fill(c.drawRecord, { date: fmt(d.drawn_at), who: whoName(d.drawn_by) })}{d.witness_note ? ` · “${d.witness_note}”` : ""}</li>)}
                    </ul>
                  </details>
                )}
              </div>
            )}
            <ol className="list" style={{ paddingLeft: 0 }}>
              {(slots ?? []).map((s) => {
                const m = byId.get(s.member_id);
                const done = !!s.meeting_id || s.collected_before;
                const isNext = s.position === nextPos;
                return (
                  <li key={s.id} className={`row${done ? " is-done" : ""}`}>
                    <span className="num" style={{ width: 28 }}>{s.position}</span>
                    <span className="row-main">
                      <span className="row-title">{m?.name}{(m?.hands ?? 1) > 1 ? ` · ${fill(c.handNo, { n: s.hand_no })}` : ""}</span>
                      <span className="row-sub">{s.planned_date ? fmt(s.planned_date) : c.byBidding}</span>
                    </span>
                    {done ? <span className="chip chip-muted">{s.collected_before && !s.meeting_id ? c.collectedBefore : c.collected}</span> : isNext && cycle.status === "active" && cycle.order_method !== "bidding" ? <span className="turn">{c.next}</span> : null}
                  </li>
                );
              })}
            </ol>
            {canMarkBefore && (
              <form action={setCollectedBefore.bind(null, gid, cycle.id)} className="card stack">
                <div className="field">
                  <label htmlFor="before">{c.beforeLabel}</label>
                  <span className="hint" id="before-hint">{c.beforeHint}</span>
                  <select id="before" name="count" className="input" defaultValue={before} aria-describedby="before-hint">
                    {Array.from({ length: (slots ?? []).length + 1 }, (_, i) => <option key={i} value={i}>{i === 0 ? c.beforeNone : fill(c.beforeN, { n: i })}</option>)}
                  </select>
                </div>
                <button className="btn btn-ghost btn-block">{c.beforeSave}</button>
              </form>
            )}
            {cycle.status === "draft" && (
              <>
                <form action={startCycle.bind(null, gid, cycle.id)} className="stack">
                  <button className="btn btn-block">{c.start}</button>
                  <p className="small muted">{c.startHint}</p>
                </form>
                <details className="card">
                  <summary className="btn-link">{c.drawAgain} / {c.setManual}</summary>
                  <CycleForm t={formT} hands={currentOrder} firstDate={firstDate} action={saveCycle.bind(null, gid, cycle.id, potId)} submitDraw={c.drawAgain} />
                </details>
              </>
            )}
            {cycle.status === "active" && nextPos === undefined && (
              <form action={completeCycle.bind(null, gid, cycle.id)}>
                <button className="btn btn-ghost btn-block">{c.finish}</button>
              </form>
            )}
          </>
        )}
      </main>
    </>
  );
}
