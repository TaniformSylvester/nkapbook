import { NextResponse, type NextRequest } from "next/server";
import { REF_COOKIE } from "@/lib/referral";

// nkapbook.com/r/NKAP-XXXXXX: remember which njangi sent this visitor, then show the home page.
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const res = NextResponse.redirect(new URL("/", req.url), { status: 303 });
  if (/^NKAP-[0-9A-Fa-f]{6}$/.test(code)) {
    res.cookies.set(REF_COOKIE, code.toUpperCase(), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 24 * 3600 });
  }
  return res;
}
