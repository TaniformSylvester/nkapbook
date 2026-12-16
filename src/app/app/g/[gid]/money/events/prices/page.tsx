import { ActionForm } from "@/components/ActionForm";
import { AppHeader } from "@/components/AppHeader";
import { fill } from "@/i18n";
import { ITEMS } from "@/lib/event-templates";
import { getGroupContext } from "@/lib/group";
import { currencyLabel } from "@/lib/money";
import { savePrices } from "../[eid]/plan/actions";

export default async function PricesPage({ params, searchParams }: {
  params: Promise<{ gid: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  const { gid } = await params;
  const { back } = await searchParams;
  const { sb, group, lang, t } = await getGroupContext(gid);
  const { data } = await sb.from("group_prices").select("item_key, unit_price").eq("group_id", gid);
  const price = new Map((data ?? []).map((r) => [r.item_key as string, Number(r.unit_price)]));
  const P = t.events.plan;
  const cur = currencyLabel(group.currency);
  const backHref = back && /^[0-9a-f-]{36}$/i.test(back)
    ? `/app/g/${gid}/money/events/${back}/plan`
    : `/app/g/${gid}/money/events`;

  return (
    <>
      <AppHeader lang={lang} t={t} back={backHref} title={P.prices} sub={group.name} />
      <main className="wrap stack">
        <p className="muted" style={{ margin: 0 }}>{P.pricesLead}</p>
        <ActionForm action={savePrices.bind(null, gid)} errors={t.errors} submit={P.save} okText={P.pricesSaved}>
          {Object.values(ITEMS).map((i) => (
            <div className="field" key={i.key}>
              <label htmlFor={`price_${i.key}`}>{i.label[lang]} <span className="muted small">{fill(P.unitPrice, { unit: i.unit[lang], cur })}</span></label>
              <input id={`price_${i.key}`} name={`price_${i.key}`} className="input num" inputMode="numeric"
                defaultValue={price.has(i.key) ? price.get(i.key) : ""} />
            </div>
          ))}
        </ActionForm>
      </main>
    </>
  );
}
