"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

/** Confirm (the money arrived) or turn down a payment a member reported on their link. */
export async function decideClaim(gid: string, claimId: string, accept: boolean) {
  if (!UUID.test(gid) || !UUID.test(claimId)) return;
  const sb = await supabaseServer();
  await sb.rpc("decide_claim", { p_claim: claimId, p_accept: accept });
  revalidatePath(`/app/g/${gid}`, "layout");
}
