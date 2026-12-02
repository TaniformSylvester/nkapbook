import { NextResponse, type NextRequest } from "next/server";
import { isLang } from "@/i18n";
import { loadReceiptRows } from "@/lib/receipts-data";
import { supabaseServer } from "@/lib/supabase/server";
import type { Group } from "@/lib/types";
import { waLink } from "@/lib/whatsapp";

const UUID = /^[0-9a-f-]{36}$/i;

// Records that an official sent a receipt, then opens WhatsApp with it ready.
export async function GET(req: NextRequest, { params }: { params: Promise<{ gid: string; mid: string }> }) {
  const { gid, mid } = await params;
  const sp = req.nextUrl.searchParams;
  const member = sp.get("m") ?? "";
  const lang = sp.get("l");
  if (!UUID.test(gid) || !UUID.test(mid) || !UUID.test(member) || !isLang(lang)) return new NextResponse("Bad request", { status: 400 });
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", req.url));
  const { data: group } = await sb.from("groups").select("*").eq("id", gid).maybeSingle<Group>();
  if (!group) return new NextResponse("Not found", { status: 404 });
  const row = (await loadReceiptRows(sb, group, mid, lang, sp.get("link") === "1"))?.rows.find((r) => r.member_id === member);
  if (!row?.phone) return new NextResponse("Not found", { status: 404 });
  const { error } = await sb.from("receipt_log").insert({ group_id: gid, member_id: member, meeting_id: mid, sent_by: auth.user.id });
  if (error) return new NextResponse("Not allowed", { status: 403 });
  return NextResponse.redirect(waLink(row.phone, row.text), { status: 303 });
}
