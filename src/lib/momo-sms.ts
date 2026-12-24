// Reads a Mobile Money confirmation SMS that a member pastes in, to fill their "I've paid" claim:
// the amount sent, the transaction reference and MTN or Orange. Nothing is sent anywhere; the member
// checks the filled fields before sending the claim, and an official still confirms it.
// SMS wording changes between operators, countries and over time, so this is deliberately tolerant
// and returns only what it is sure of.

export type MomoSms = { amount: number | null; reference: string | null; method: "mtn_momo" | "orange_money" | null };

// Amount written as 10000, 10 000, 10,000 or 10.000 (thousands), optionally with decimals, next to FCFA/XAF/XOF/CFA/F.
const AMOUNT = String.raw`(\d{1,3}(?:[ .,\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
const CUR = String.raw`(?:F\s?CFA|FCFA|XAF|XOF|CFA|F\b)`;

/** Words next to the amounts we must NOT take: fees, balances, taxes. */
const NOT_SENT = /(frais|fee|fees|charge|solde|balance|tax|taxe|commission)\s*[:=]?\s*$/i;

/** Words that mark the amount actually sent or paid. */
const SENT = /(transf\w*|envoy\w*|sent|send|paid|pay\w*|paiement|depot|dépôt|deposit|retrait|withdraw\w*|montant|amount)/i;

function toNumber(raw: string): number | null {
  const n = Number(raw.replace(/[ .,\u00a0\u202f]/g, ""));
  return Number.isFinite(n) && n > 0 && n <= 100_000_000 ? n : null;
}

function findAmount(text: string): number | null {
  const re = new RegExp(String.raw`(?:${CUR}\s*${AMOUNT}|${AMOUNT}\s*${CUR})`, "gi");
  const found: { n: number; before: string }[] = [];
  for (let m; (m = re.exec(text)); ) {
    // group 1 = currency first ("XAF 10,000"), group 2 = currency after ("10 000 FCFA")
    const n = toNumber(m[1] ?? m[2] ?? "");
    if (n !== null) found.push({ n, before: text.slice(Math.max(0, m.index - 40), m.index) });
  }
  const usable = found.filter((f) => !NOT_SENT.test(f.before));
  // Prefer the amount right after a word like "transfer" or "payment"; else the first usable one
  // (the amount sent comes before the fees and the new balance in these messages).
  return (usable.find((f) => SENT.test(f.before)) ?? usable[0])?.n ?? null;
}

function findReference(text: string): string | null {
  const patterns = [
    /(?:financial\s+)?transaction\s*(?:id|ref(?:erence)?|no\.?|number)\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9.\-_]{3,63})/i,
    /id\s+(?:de\s+)?(?:la\s+)?transaction\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9.\-_]{3,63})/i,
    /r[ée]f[ée]rence\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9.\-_]{3,63})/i,
    /\bref\s*[:#.]\s*([A-Za-z0-9][A-Za-z0-9.\-_]{3,63})/i,
    /\btxn\s*(?:id)?\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9.\-_]{3,63})/i,
    /\bID\s*[:#]\s*([A-Za-z0-9][A-Za-z0-9.\-_]{3,63})/,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) return m[1].replace(/[.\-_]+$/, "");
  }
  return null;
}

function findMethod(text: string): MomoSms["method"] {
  if (/orange/i.test(text) || /\b(OM|CO|PP|MP)\d{6}\.\d{4}\./.test(text)) return "orange_money";
  if (/\bmtn\b|mobile\s*money|\bmomo\b/i.test(text)) return "mtn_momo";
  return null;
}

export function parseMomoSms(sms: string): MomoSms {
  const text = sms.replace(/\s+/g, " ").trim().slice(0, 2000);
  if (!text) return { amount: null, reference: null, method: null };
  return { amount: findAmount(text), reference: findReference(text), method: findMethod(text) };
}
