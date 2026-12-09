import { describe, expect, it } from "vitest";
import { assetLinks } from "@/lib/assetlinks";
import { detectPlayApp } from "@/lib/play";

const FP = "AB:".repeat(31) + "CD";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("detectPlayApp", () => {
  it("recognises the Play app from its referrer and remembers it for the tab", () => {
    const store = memory();
    expect(detectPlayApp("android-app://com.nkapbook.app/", store)).toBe(true);
    expect(detectPlayApp("https://nkapbook.com/app", store)).toBe(true);
  });
  it("a normal browser, or another app, is not the Play app", () => {
    expect(detectPlayApp("", memory())).toBe(false);
    expect(detectPlayApp("https://www.google.com/", memory())).toBe(false);
    expect(detectPlayApp("android-app://com.whatsapp/", memory())).toBe(false);
  });
  it("works when storage is blocked", () => {
    const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
    expect(detectPlayApp("android-app://com.nkapbook.app", broken)).toBe(true);
    expect(detectPlayApp("", broken)).toBe(false);
    expect(detectPlayApp("", null)).toBe(false);
  });
});

describe("assetLinks", () => {
  it("is empty until a fingerprint is set", () => {
    expect(assetLinks(undefined)).toEqual([]);
    expect(assetLinks("not-a-fingerprint")).toEqual([]);
  });
  it("lists valid fingerprints for the NkapBook package, ignoring junk", () => {
    const out = assetLinks(` ${FP.toLowerCase()} , junk, ${FP.replace(/AB/g, "12")}`);
    expect(out).toHaveLength(1);
    expect(out[0]!.target).toEqual({
      namespace: "android_app",
      package_name: "com.nkapbook.app",
      sha256_cert_fingerprints: [FP, FP.replace(/AB/g, "12")],
    });
    expect(out[0]!.relation).toEqual(["delegate_permission/common.handle_all_urls"]);
  });
});
