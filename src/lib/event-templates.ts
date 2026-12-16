// Ready-made plans for group events: what to buy (quantities from the number of guests) and the jobs
// to do before and after, by type of event. Prices come from the group's own price list, never from here.
// The lists are a starting point: officials change quantities, prices and jobs on each plan.
import type { Lang } from "@/i18n";

type T3 = Record<Lang, string>;
export type EventKind = "death" | "birth" | "wedding" | "party" | "anniversary" | "visit" | "other";

export type ItemDef = {
  key: string;
  label: T3;
  unit: T3;
  /** quantity for this many guests (at least 1) */
  qty: (guests: number) => number;
  /** "handover": the money goes to the member the event is for, it isn't bought */
  mode?: "buy" | "handover";
};
export type TaskDef = { key: string; label: T3; daysBefore: number };

const up = (n: number) => Math.max(1, Math.ceil(n));
const one = () => 1;

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------
export const ITEMS: Record<string, ItemDef> = {
  beer: { key: "beer", label: { en: "Beer", fr: "Bière", pcm: "Beer" }, unit: { en: "crate of 12", fr: "casier de 12", pcm: "crate of 12" }, qty: (g) => up((g * 2) / 12) },
  soft: { key: "soft", label: { en: "Soft drinks", fr: "Jus et sucreries", pcm: "Sweet drinks" }, unit: { en: "crate of 12", fr: "casier de 12", pcm: "crate of 12" }, qty: (g) => up(g / 12) },
  water: { key: "water", label: { en: "Water", fr: "Eau", pcm: "Water" }, unit: { en: "pack of 12", fr: "pack de 12", pcm: "pack of 12" }, qty: (g) => up(g / 12) },
  food: { key: "food", label: { en: "Food", fr: "Nourriture", pcm: "Chop" }, unit: { en: "plate", fr: "assiette", pcm: "plate" }, qty: (g) => up(g) },
  hall: { key: "hall", label: { en: "Hall", fr: "Salle", pcm: "Hall" }, unit: { en: "day", fr: "jour", pcm: "day" }, qty: one },
  chairs: { key: "chairs", label: { en: "Chairs (rented)", fr: "Chaises (location)", pcm: "Chair (rent)" }, unit: { en: "chair", fr: "chaise", pcm: "chair" }, qty: (g) => up(g) },
  tables: { key: "tables", label: { en: "Tables (rented)", fr: "Tables (location)", pcm: "Table (rent)" }, unit: { en: "table", fr: "table", pcm: "table" }, qty: (g) => up(g / 8) },
  tent: { key: "tent", label: { en: "Tent / canopy", fr: "Bâche / tente", pcm: "Canopy" }, unit: { en: "tent (50 people)", fr: "bâche (50 personnes)", pcm: "canopy (50 people)" }, qty: (g) => up(g / 50) },
  sound: { key: "sound", label: { en: "Music / DJ", fr: "Musique / DJ", pcm: "Music / DJ" }, unit: { en: "event", fr: "événement", pcm: "event" }, qty: one },
  deco: { key: "deco", label: { en: "Decoration", fr: "Décoration", pcm: "Decoration" }, unit: { en: "event", fr: "événement", pcm: "event" }, qty: one },
  disposables: { key: "disposables", label: { en: "Plates, cups and serviettes", fr: "Assiettes, gobelets et serviettes", pcm: "Plate, cup and serviette" }, unit: { en: "guest", fr: "invité", pcm: "guest" }, qty: (g) => up(g) },
  supplies_trip: { key: "supplies_trip", label: { en: "Transport of supplies", fr: "Transport du matériel", pcm: "Transport for the things" }, unit: { en: "trip", fr: "voyage", pcm: "trip" }, qty: one },
  cake: { key: "cake", label: { en: "Cake", fr: "Gâteau", pcm: "Cake" }, unit: { en: "cake", fr: "gâteau", pcm: "cake" }, qty: one },
  photographer: { key: "photographer", label: { en: "Photographer", fr: "Photographe", pcm: "Photographer" }, unit: { en: "event", fr: "événement", pcm: "event" }, qty: one },
  uniform: { key: "uniform", label: { en: "Uniform cloth", fr: "Tissu uniforme", pcm: "Uniform cloth" }, unit: { en: "person", fr: "personne", pcm: "person" }, qty: (g) => up(g) },
  seats: { key: "seats", label: { en: "Transport for members", fr: "Transport des membres", pcm: "Transport for members" }, unit: { en: "seat", fr: "place", pcm: "seat" }, qty: (g) => up(g) },
  rice: { key: "rice", label: { en: "Bag of rice for the family", fr: "Sac de riz pour la famille", pcm: "Bag of rice for the family" }, unit: { en: "bag", fr: "sac", pcm: "bag" }, qty: one },
  oil: { key: "oil", label: { en: "Cooking oil for the family", fr: "Huile pour la famille", pcm: "Oil for the family" }, unit: { en: "jerrycan", fr: "bidon", pcm: "jerrycan" }, qty: one },
  wreath: { key: "wreath", label: { en: "Wreath", fr: "Couronne de fleurs", pcm: "Wreath" }, unit: { en: "wreath", fr: "couronne", pcm: "wreath" }, qty: one },
  baby_gift: { key: "baby_gift", label: { en: "Gift for the baby", fr: "Cadeau pour le bébé", pcm: "Gift for the pikin" }, unit: { en: "gift", fr: "cadeau", pcm: "gift" }, qty: one },
  fruit: { key: "fruit", label: { en: "Fruit basket", fr: "Panier de fruits", pcm: "Basket of fruit" }, unit: { en: "basket", fr: "panier", pcm: "basket" }, qty: one },
  envelope: { key: "envelope", label: { en: "Envelope (cash gift)", fr: "Enveloppe (don en espèces)", pcm: "Envelope (money gift)" }, unit: { en: "envelope", fr: "enveloppe", pcm: "envelope" }, qty: one, mode: "handover" },
};

// ---------------------------------------------------------------------------
// Jobs (days before the event; negative = after)
// ---------------------------------------------------------------------------
const TASKS: Record<string, TaskDef> = {
  budget: { key: "budget", daysBefore: 21, label: { en: "Agree the budget and what each member pays", fr: "Valider le budget et la part de chaque membre", pcm: "Agree the budget and how much each member go pay" } },
  collect: { key: "collect", daysBefore: 7, label: { en: "Collect members' contributions", fr: "Collecter les cotisations des membres", pcm: "Collect members their money" } },
  collect_fast: { key: "collect_fast", daysBefore: 2, label: { en: "Collect members' contributions", fr: "Collecter les cotisations des membres", pcm: "Collect members their money" } },
  hall: { key: "hall", daysBefore: 21, label: { en: "Book the hall", fr: "Réserver la salle", pcm: "Book the hall" } },
  sound: { key: "sound", daysBefore: 14, label: { en: "Book the music / DJ", fr: "Réserver la musique / le DJ", pcm: "Book the music / DJ" } },
  rent: { key: "rent", daysBefore: 7, label: { en: "Rent chairs, tables and tent", fr: "Louer chaises, tables et bâche", pcm: "Rent chair, table and canopy" } },
  food: { key: "food", daysBefore: 5, label: { en: "Order the food", fr: "Commander la nourriture", pcm: "Order the chop" } },
  drinks: { key: "drinks", daysBefore: 2, label: { en: "Buy the drinks", fr: "Acheter les boissons", pcm: "Buy the drinks" } },
  announce: { key: "announce", daysBefore: 3, label: { en: "Share the programme on WhatsApp", fr: "Partager le programme sur WhatsApp", pcm: "Share the programme for WhatsApp" } },
  setup: { key: "setup", daysBefore: 0, label: { en: "Set up and decorate", fr: "Installer et décorer", pcm: "Arrange and decorate" } },
  return: { key: "return", daysBefore: -1, label: { en: "Clean up and return rented things", fr: "Nettoyer et rendre le matériel loué", pcm: "Clean and return the things weh we rent" } },
  cake: { key: "cake", daysBefore: 5, label: { en: "Order the cake", fr: "Commander le gâteau", pcm: "Order the cake" } },
  photographer: { key: "photographer", daysBefore: 14, label: { en: "Book a photographer", fr: "Réserver un photographe", pcm: "Book photographer" } },
  uniform: { key: "uniform", daysBefore: 30, label: { en: "Buy the uniform cloth and see the tailor", fr: "Acheter le tissu et voir le couturier", pcm: "Buy uniform cloth and see tailor" } },
  travellers: { key: "travellers", daysBefore: 2, label: { en: "Agree who travels", fr: "Décider qui voyage", pcm: "Agree who go travel" } },
  transport: { key: "transport", daysBefore: 1, label: { en: "Book the transport", fr: "Réserver le transport", pcm: "Book the transport" } },
  family_items: { key: "family_items", daysBefore: 1, label: { en: "Buy drinks, rice and oil for the family", fr: "Acheter boissons, riz et huile pour la famille", pcm: "Buy drinks, rice and oil for the family" } },
  wreath: { key: "wreath", daysBefore: 1, label: { en: "Buy the wreath", fr: "Acheter la couronne", pcm: "Buy the wreath" } },
  gift: { key: "gift", daysBefore: 2, label: { en: "Buy the gift", fr: "Acheter le cadeau", pcm: "Buy the gift" } },
  envelope: { key: "envelope", daysBefore: 0, label: { en: "Hand over the envelope", fr: "Remettre l’enveloppe", pcm: "Give the envelope" } },
  report: { key: "report", daysBefore: -3, label: { en: "Close the event and share the spending report", fr: "Clôturer l’événement et partager le rapport", pcm: "Close the event and share the spending report" } },
  buy: { key: "buy", daysBefore: 2, label: { en: "Buy what is needed", fr: "Acheter ce qu’il faut", pcm: "Buy wetin we need" } },
};

// ---------------------------------------------------------------------------
// Templates by type of event
// ---------------------------------------------------------------------------
const PARTY_ITEMS = ["beer", "soft", "water", "food", "hall", "chairs", "tables", "tent", "sound", "deco", "disposables", "supplies_trip"];
const PARTY_TASKS = ["budget", "hall", "sound", "collect", "rent", "food", "announce", "drinks", "setup", "return", "report"];

export const TEMPLATES: Record<EventKind, { items: string[]; tasks: string[]; guests: number }> = {
  party: { items: PARTY_ITEMS, tasks: PARTY_TASKS, guests: 50 },
  anniversary: { items: [...PARTY_ITEMS, "cake", "photographer", "uniform"], tasks: ["uniform", ...PARTY_TASKS.slice(0, 3), "photographer", ...PARTY_TASKS.slice(3), "cake"], guests: 80 },
  wedding: { items: ["envelope", "beer", "soft", "uniform", "seats"], tasks: ["uniform", "budget", "collect", "transport", "envelope", "report"], guests: 20 },
  death: { items: ["envelope", "beer", "soft", "rice", "oil", "wreath", "seats"], tasks: ["collect_fast", "travellers", "family_items", "wreath", "transport", "envelope", "report"], guests: 15 },
  birth: { items: ["envelope", "baby_gift", "soft", "seats"], tasks: ["collect", "gift", "transport", "envelope", "report"], guests: 10 },
  visit: { items: ["envelope", "fruit", "soft", "seats"], tasks: ["collect_fast", "gift", "transport", "envelope", "report"], guests: 5 },
  other: { items: ["hall", "food", "soft", "water", "chairs", "supplies_trip"], tasks: ["budget", "collect", "buy", "report"], guests: 30 },
};

export const isEventKind = (k: unknown): k is EventKind => typeof k === "string" && k in TEMPLATES;

export type PlanItem = { item_key: string | null; label: string; unit: string; quantity: number; unit_price: number; mode: "buy" | "handover"; sort: number };
export type PlanTask = { task_key: string; label: string; due_date: string | null; sort: number };

/** YYYY-MM-DD minus n days (no time zones involved). */
export function daysBefore(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** The ready-made plan for an event: items with quantities and the group's prices, and dated jobs. */
export function buildPlan(kind: EventKind, guests: number, lang: Lang, prices: Record<string, number>, eventDate: string | null) {
  const t = TEMPLATES[kind] ?? TEMPLATES.other;
  const g = Math.max(1, Math.min(10000, Math.round(guests)));
  const items: PlanItem[] = t.items.map((key, i) => {
    const d = ITEMS[key]!;
    return { item_key: key, label: d.label[lang], unit: d.unit[lang], quantity: d.qty(g), unit_price: Math.max(0, Math.round(prices[key] ?? 0)), mode: d.mode ?? "buy", sort: i };
  });
  const tasks: PlanTask[] = t.tasks.map((key, i) => {
    const d = TASKS[key]!;
    return { task_key: key, label: d.label[lang], due_date: eventDate ? daysBefore(eventDate, d.daysBefore) : null, sort: i };
  });
  return { items, tasks };
}

/** A round amount to ask each member: 500 FCFA, ₦500, ฿50, KSh 50, R 10, otherwise 5. */
export function roundStep(currency: string): number {
  if (["XAF", "XOF", "NGN"].includes(currency)) return 500;
  if (["THB", "KES"].includes(currency)) return 50;
  if (currency === "ZAR") return 10;
  return 5;
}

export type BudgetLine = { quantity: number; unit_price: number; mode: "buy" | "handover"; brought?: boolean };

/** Budget: the cost of what's still to be paid for (brought-in-kind lines cost nothing), a margin, and a round share per member. */
export function planBudget(lines: BudgetLine[], marginPct: number, members: number, currency: string) {
  const subtotal = lines.filter((l) => !l.brought).reduce((a, l) => a + Math.round(l.quantity * l.unit_price), 0);
  const margin = Math.round((subtotal * Math.max(0, marginPct)) / 100);
  const total = subtotal + margin;
  const step = roundStep(currency);
  const perMember = members > 0 && total > 0 ? Math.ceil(total / members / step) * step : 0;
  return { subtotal, margin, total, perMember, unpriced: lines.filter((l) => !l.brought && l.unit_price === 0).length };
}
