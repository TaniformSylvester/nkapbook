import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const calls: { rpc: string; args: unknown }[] = [];
let stored: { public: string; private: string } | null = null;
let targets: { endpoint: string; p256dh: string; auth: string }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    rpc: async (name: string, args: unknown) => {
      calls.push({ rpc: name, args });
      if (name === "vapid_keys") return { data: stored };
      if (name === "set_vapid_keys") {
        const a = args as { p_public: string; p_private: string };
        stored ??= { public: a.p_public, private: a.p_private };
        return { data: stored };
      }
      if (name === "push_targets") return { data: targets };
      return { data: null };
    },
  }),
}));
const sent: { endpoint: string; payload: string }[] = [];
vi.mock("web-push", () => ({
  generateVAPIDKeys: () => ({ publicKey: "PUB", privateKey: "PRIV" }),
  sendNotification: async (sub: { endpoint: string }, payload: string) => {
    if (sub.endpoint.endsWith("gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    if (sub.endpoint.endsWith("down")) throw Object.assign(new Error("down"), { statusCode: 500 });
    sent.push({ endpoint: sub.endpoint, payload });
  },
}));

const { notifyOfficials, vapidKeys } = await import("@/lib/push");
const t = (e: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${e}`, p256dh: "k".repeat(30), auth: "a".repeat(10) });

describe("phone alerts", () => {
  beforeEach(() => { calls.length = 0; sent.length = 0; });

  it("creates the signing keys once and reuses them", async () => {
    expect((await vapidKeys()).public).toBe("PUB");
    expect((await vapidKeys()).public).toBe("PUB");
    expect(calls.filter((c) => c.rpc === "set_vapid_keys")).toHaveLength(1);
  });

  it("sends to every official's phone, forgets phones that are gone, and never throws", async () => {
    targets = [t("a"), t("gone"), t("down"), t("b")];
    const r = await notifyOfficials("g1", { title: "Mary reported 5,000 FCFA", body: "MTN MoMo, ID MP1", url: "/app/g/g1/claims" });
    expect(r).toEqual({ sent: 2, failed: 2 });
    expect(sent.map((s) => s.endpoint.split("/").pop())).toEqual(["a", "b"]);
    expect(JSON.parse(sent[0]!.payload)).toMatchObject({ title: "Mary reported 5,000 FCFA", url: "/app/g/g1/claims" });
    expect(calls.filter((c) => c.rpc === "drop_push_subscription").map((c) => (c.args as { p_endpoint: string }).p_endpoint)).toEqual([t("gone").endpoint]);
  });

  it("does nothing when nobody turned alerts on", async () => {
    targets = [];
    expect(await notifyOfficials("g1", { title: "x", body: "y", url: "/app" })).toEqual({ sent: 0, failed: 0 });
  });
});
