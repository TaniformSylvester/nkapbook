import { describe, expect, it } from "vitest";
import { checkClaim as check, hasCode, payCode, payStatus, type BankClaim, type Deposit } from "@/lib/bank-match";
import { imageType } from "@/lib/slip-photo";

const claim: BankClaim = { id: "c", amount: 10000, reference: "00123-A", paid_on: "2026-12-20", claimed_at: "2026-12-21T09:00:00Z", code: 7 };
const dep = (o: Partial<Deposit>): Deposit => ({ id: "d", amount: 10000, deposited_on: "2026-12-20", reference: null, depositor: null, ...o });

const checkClaim = (c: BankClaim, free: Deposit[], others: BankClaim[] = [], codes: number[] = []) => check(c, free, others, codes);

describe("bank check matching", () => {
  it("never offers another member's deposit to a made-up slip", () => {
    const fake: BankClaim = { ...claim, id: "fake", reference: "999999", code: 3 };
    const real = dep({ reference: "00123-A" });
    expect(checkClaim(fake, [real], [claim, fake]).matches).toEqual([]);
    expect(checkClaim(claim, [real], [claim, fake]).matches[0]?.how).toBe("sure");
    expect(checkClaim(fake, [dep({ depositor: "MARY NK-07" })], [fake], [3, 7]).matches).toEqual([]); // her code, even before she reports
    expect(checkClaim(fake, [dep({ amount: 1000, reference: "999999" }), dep({})], [fake]).matches).toEqual([]); // edited slip
  });
  it("is sure when the slip number or the member code agrees", () => {
    expect(checkClaim(claim, [dep({ reference: "123a", deposited_on: "2026-11-01" })]).matches[0]?.how).toBe("sure");
    expect(checkClaim(claim, [dep({ depositor: "MARY NDI NK07" })]).matches[0]?.how).toBe("sure");
  });
  it("only says maybe for the same amount around the same date", () => {
    expect(checkClaim(claim, [dep({ deposited_on: "2026-12-23" })]).matches[0]?.how).toBe("maybe");
    expect(checkClaim(claim, [dep({ deposited_on: "2026-12-01" })]).matches).toEqual([]);
  });
  it("finds nothing for a made-up slip, and lists sure matches first", () => {
    expect(checkClaim(claim, [dep({ amount: 5000 })])).toEqual({ matches: [], otherAmount: null, oldDays: null });
    expect(checkClaim(claim, [dep({ id: "a" }), dep({ id: "b", reference: "123A" })]).matches.map((m) => m.deposit.id)).toEqual(["b", "a"]);
  });
  it("warns when the slip number is in the bank for another amount (an edited slip)", () => {
    const r = checkClaim(claim, [dep({ amount: 1000, reference: "123A" })]);
    expect(r.matches).toEqual([]);
    expect(r.otherAmount?.amount).toBe(1000);
  });
  it("warns about old slips", () => {
    expect(checkClaim({ ...claim, paid_on: "2026-11-21" }, []).oldDays).toBe(30);
    expect(checkClaim({ ...claim, paid_on: null }, []).oldDays).toBeNull();
  });
  it("reads member codes without mixing up NK-07 and NK-071", () => {
    expect([payCode(7), payCode(112)]).toEqual(["NK-07", "NK-112"]);
    expect(["nk 7", "NK-07", "NK.007 Mary"].every((s) => hasCode(s, 7))).toBe(true);
    expect(["NK-071", "BANK 7", "", "NK-17"].some((s) => hasCode(s, 7))).toBe(false);
    expect(hasCode("NK-07", null)).toBe(false);
  });
  it("puts a report being checked before money owed", () => {
    expect([payStatus(5000, true), payStatus(5000, false), payStatus(0, false)]).toEqual(["waiting", "owing", "clear"]);
  });
  it("accepts only real images as slip photos", () => {
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(imageType(new TextEncoder().encode("RIFF1234WEBPVP8 "))?.ext).toBe("webp");
    expect(imageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });
});
