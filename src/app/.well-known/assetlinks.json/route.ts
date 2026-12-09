import { NextResponse } from "next/server";
import { assetLinks } from "@/lib/assetlinks";

export function GET() {
  return NextResponse.json(assetLinks(process.env.ANDROID_SHA256_FINGERPRINTS), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
