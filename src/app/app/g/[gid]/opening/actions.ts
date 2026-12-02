"use server";
import { revalidatePath } from "next/cache";
import { errorKey, type ActionResult } from "@/lib/actions";
import { parseAmount } from "@/lib/forms";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const amount = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  if (v === "" || /^0+$/.test(v)) return 0;
  return parseAmount(v); // null = not a valid amount
};

export async function recordOpening(gid: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(gid) || f.get("checked") !== "on") return { error: "invalid" };
  const members = [];
  for (const id of f.getAll("member").map(String)) {
    if (!UUID.test(id)) return { error: "invalid" };
    const row = { member_id: id, owing: amount(f, `owing_${id}`), fines: amount(f, `fines_${id}`), savings: amount(f, `savings_${id}`), loan: amount(f, `loan_${id}`) };
    if (Object.values(row).some((x) => x === null)) return { error: "invalid" };
    const due = String(f.get(`due_${id}`) ?? "");
    members.push({ ...row, ...(row.loan && /^\d{4}-\d{2}-\d{2}$/.test(due) ? { loan_due: due } : {}) });
  }
  const cashRaw = String(f.get("fund_cash") ?? "").trim();
  const cash = cashRaw === "" ? null : amount(f, "fund_cash");
  if (cashRaw !== "" && cash === null) return { error: "invalid" };
  const sb = await supabaseServer();
  const { error } = await sb.rpc("record_opening_balances", {
    p_group: gid,
    p_data: { members: members.filter((m) => m.owing || m.fines || m.savings || m.loan), ...(cash === null ? {} : { fund_cash: cash }) },
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/app/g/${gid}`, "layout");
  return { ok: true };
}
