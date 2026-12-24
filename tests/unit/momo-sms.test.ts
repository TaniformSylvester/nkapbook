import { describe, expect, it } from "vitest";
import { parseMomoSms } from "@/lib/momo-sms";

describe("parseMomoSms", () => {
  it("reads an MTN MoMo transfer in French, ignoring fees and balance", () => {
    const sms = "Transfert de 10000 FCFA effectue avec succes a JOHN DOE (237670000000) le 2026-12-20 10:15:00. "
      + "ID de transaction: 9876543210. Frais: 100 FCFA. Nouveau solde: 25300 FCFA.";
    expect(parseMomoSms(sms)).toEqual({ amount: 10000, reference: "9876543210", method: null });
  });

  it("reads an MTN MoMo message in English with spaces in the amount", () => {
    const sms = "Y'ello. You have transferred 15 000 FCFA to MARY NGWA (237677000000) on 2026-12-20. "
      + "Financial Transaction Id: 1234567890. Fee was 0 FCFA. Your new balance: 2 500 FCFA. MTN MoMo";
    expect(parseMomoSms(sms)).toEqual({ amount: 15000, reference: "1234567890", method: "mtn_momo" });
  });

  it("reads an Orange Money transfer", () => {
    const sms = "Transfert de 5,000 FCFA vers le 237699000000 reussi. ID: CO261220.1015.A12345. "
      + "Frais: 50 FCFA. Nouveau solde: 12,450 FCFA. Orange Money";
    expect(parseMomoSms(sms)).toEqual({ amount: 5000, reference: "CO261220.1015.A12345", method: "orange_money" });
  });

  it("takes the amount sent even when the balance comes first", () => {
    const sms = "Solde: 40000 FCFA. Paiement de 2000 FCFA a NJANGI. Ref: AB12CD34";
    expect(parseMomoSms(sms)).toMatchObject({ amount: 2000, reference: "AB12CD34" });
  });

  it("reads XAF written before the amount", () => {
    expect(parseMomoSms("You sent XAF 7,500 to Paul. Transaction ID: TX99887766").amount).toBe(7500);
  });

  it("returns nothing for text that isn't a payment", () => {
    expect(parseMomoSms("Hello, see you on Sunday")).toEqual({ amount: null, reference: null, method: null });
    expect(parseMomoSms("")).toEqual({ amount: null, reference: null, method: null });
  });
});
