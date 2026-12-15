import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync } from "node:fs";
import en from "@/i18n/en";
import pcm from "@/i18n/pcm";

// The member page is a server component; stub its server-only dependencies.
vi.mock("server-only", () => ({}));
let view: unknown;
let events: unknown = [];
let lang: "en" | "pcm" = "pcm";
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    rpc: async (name: string) => { rpcCalls++; return { data: name === "member_events" ? events : view, error: null }; },
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://signed.example/${p}` })) }) }) },
  }),
}));
vi.mock("@/lib/client-ip", () => ({ clientIp: async () => "127.0.0.1" }));
let ua = "Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36";
let rpcCalls = 0;
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": ua }) }));
vi.mock("@/i18n/server", () => ({
  getT: async () => ({ lang, t: lang === "pcm" ? pcm : en }),
}));
vi.mock("@/app/m/[token]/actions", () => ({ confirmPayout: () => {}, claimPayment: () => {} }));
vi.mock("@/components/actions", () => ({ setLang: () => {} }));

const TOKEN = "A".repeat(43);
const mary = {
  status: "ok",
  member: { name: "Mary Ndi", hands: 2, status: "active" },
  group: { name: "Unity Njangi", town: "Bamenda", language: "pcm" },
  totals: { paid: 45000, contribution_owing: 5000, credit: 0, fines_owing: 500, loans_owing: 0, events_owing: 0, received: 30000 },
  next: { date: "2027-03-07", collector: "Grace" },
  turns: [
    { position: 2, hand_no: 1, planned_date: "2027-01-03", meeting_date: "2027-01-03" },
    { position: 7, hand_no: 2, planned_date: "2027-03-14", meeting_date: null },
  ],
  payouts: [{ id: "p1", amount: 30000, method: "cash", date: "2027-01-03", confirmed_at: null }],
  history: [
    { id: "h1", kind: "contribution_paid", amount: 10000, method: "mtn_momo", date: "2027-02-07", correction: false, reason: null, corrected: false },
    { id: "h2", kind: "contribution_paid", amount: 9000, method: "cash", date: "2027-01-03", correction: true, reason: "Recorded twice", corrected: false },
    { id: "h3", kind: "contribution_paid", amount: 9000, method: "cash", date: "2027-01-03", correction: false, reason: null, corrected: true },
    { id: "h4", kind: "fine_charged", amount: 500, method: null, date: "2027-01-03", correction: false, reason: null, corrected: false },
  ],
};

async function render() {
  const { default: Page } = await import("@/app/m/[token]/page");
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ token: TOKEN }) }));
}

describe("member page (My NkapBook)", () => {
  beforeEach(() => {
    view = mary;
    lang = "pcm";
  });

  it("shows totals, turn, payout confirmation and history in Pidgin", async () => {
    const html = await render();
    if (process.env.DUMP_HTML) writeFileSync(process.env.DUMP_HTML, html);
    expect(html).toContain("Hello Mary");
    expect(html).toContain("You don pay");
    expect(html).toContain("45,000 FCFA");
    expect(html).toContain("You dey owe");
    expect(html).toContain("5,500 FCFA"); // 5,000 contributions + 500 fine
    expect(html).toContain("Your turn na 14 March 2027");
    expect(html).toContain("Yes, I don receive 30,000 FCFA");
    expect(html).toContain("Correction");
    expect(html).toContain("Recorded twice");
    expect(html).toContain("Na Grace go chop for next meeting.");
  });

  it("shows a clear message when the link was reset", async () => {
    view = { status: "revoked" };
    lang = "en";
    expect(await render()).toContain("This link no longer works");
  });

  it("never shows other members' names beyond the next collector's first name", async () => {
    const html = await render();
    expect(html).not.toMatch(/Grace [A-Z]/);
  });

  it("a WhatsApp link preview gets no member data and doesn't count as opened", async () => {
    view = mary;
    ua = "WhatsApp/2.24.1.6 A";
    rpcCalls = 0;
    const html = await render();
    expect(rpcCalls).toBe(0);
    expect(html).not.toContain("Mary");
    expect(html).not.toContain("45,000");
    ua = "Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36";
  });
});

describe("member page: I've paid by MoMo", () => {
  it("shows the form and the member's reports with their status", async () => {
    view = { ...mary, claims: [
      { id: "c1", amount: 5000, method: "mtn_momo", reference: "MP261204.1234", status: "pending", claimed_at: "2026-12-04T10:00:00Z" },
      { id: "c2", amount: 3000, method: "orange_money", reference: "OM555666", status: "rejected", claimed_at: "2026-12-01T10:00:00Z" },
    ] };
    lang = "en";
    const html = await render();
    expect(html).toContain("Paid by MoMo or bank?");
    expect(html).toContain('name="reference"');
    expect(html).toContain("MP261204.1234");
    expect(html).toContain("Waiting");
    expect(html).toContain("Not received");
  });
});

describe("member page: officials can find their app", () => {
  it("links to the officials' sign-in", async () => {
    view = mary;
    lang = "en";
    const html = await render();
    expect(html).toContain('href="/app"');
    expect(html).toContain("Sign in to run the group");
  });
});

describe("member page: payout witnessed at the meeting", () => {
  it("shows it as confirmed in person, and doesn't ask the member to confirm", async () => {
    view = { ...mary, payouts: [{ id: "p9", amount: 50000, method: "cash", date: "2026-12-06", confirmed_at: "2026-12-06T11:00:00Z", confirmed_via: "witnessed" }] };
    lang = "en";
    const html = await render();
    expect(html).toContain("Confirmed in person at the meeting");
    expect(html).not.toContain("Yes, I received");
  });
});

describe("member page: group events", () => {
  beforeEach(() => { events = []; });
  it("shows the event, what the member owes, what they bring, and the spending report once closed", async () => {
    view = mary;
    lang = "en";
    events = [
      { id: "e1", title: "End-of-year party", kind: "party", event_date: "2026-12-27", place: "Mama Rose hall", note: "Bring your children.",
        due_date: "2026-12-20", closed_at: null, balance_to: null, for_me: false, my_due: 10000, my_paid: 4000,
        my_gifts: ["2 crates of drinks"], attendance: null, report: null },
      { id: "e2", title: "Visit to Pa Joe", kind: "visit", event_date: "2026-11-02", place: null, note: null, due_date: null,
        closed_at: "2026-11-05T10:00:00Z", balance_to: "fund", for_me: false, my_due: 2000, my_paid: 2000, my_gifts: [], attendance: "absent",
        report: { collected: 40000, handed_over: 0, spent: 30000, moved_to_fund: 10000, balance: 0,
          lines: [{ id: "x1", label: "Transport", amount: 15000, receipt: "g/e2/r.jpg" }, { id: "x2", label: "Gifts", amount: 15000, receipt: null }],
          gifts: [{ name: "Ma Grace", description: "Fruit basket" }] } },
    ];
    const html = await render();
    expect(html).toContain("Group events");
    expect(html).toContain("End-of-year party");
    expect(html).toContain("Mama Rose hall");
    expect(html).toContain("You still owe 6,000 FCFA");
    expect(html).toContain("You bring: 2 crates of drinks");
    expect(html).toContain("You paid 2,000 FCFA");
    expect(html).toContain("At the event: Absent");
    expect(html).toContain("Spending report");
    expect(html).toContain("Transport");
    expect(html).toContain("https://signed.example/g/e2/r.jpg");
    expect(html).toContain("10,000 FCFA went back to the savings fund.");
    expect(html).toContain("Ma Grace: Fruit basket");
  });

  it("the page still shows when events can't be loaded", async () => {
    view = mary;
    lang = "en";
    events = { not: "a list" };
    expect(await render()).toContain("Hello Mary");
  });
});
