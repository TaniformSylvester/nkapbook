import { expect, test } from "@playwright/test";

test("home page fits a 360px phone and has big enough touch targets", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("a,button,input")]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height < 44).length,
  );
  expect(small).toBe(0);
});

test("language switch changes the page to Pidgin and French", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "PID" }).click();
  await expect(page.getByRole("link", { name: "Sign in as official" }).first()).toBeVisible();
  await page.getByRole("button", { name: "FR" }).click();
  await expect(page.getByRole("link", { name: "Connexion des responsables" }).first()).toBeVisible();
});

test("official pages redirect to sign in", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
});

test("login rejects a non-Cameroon number with a friendly message", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Your phone number").fill("12345");
  await page.getByRole("button", { name: "Send me a code" }).click();
  await expect(page.locator(".error")).toContainText("valid phone number");
});

test("PWA manifest and service worker are served", async ({ page, request }) => {
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m.display).toBe("standalone");
  expect(m.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
  expect((await request.get("/sw.js")).ok()).toBe(true);
  await page.goto("/");
  expect(await page.evaluate(async () => !!(await navigator.serviceWorker.ready))).toBe(true);
});

test("group pages are private: signed-out visitors go to sign in", async ({ page }) => {
  for (const path of ["/app/new", "/app/g/00000000-0000-0000-0000-000000000000/members", "/app/g/00000000-0000-0000-0000-000000000000/meetings/00000000-0000-0000-0000-000000000000/summary", "/app/g/00000000-0000-0000-0000-000000000000/money/shareout", "/app/g/00000000-0000-0000-0000-000000000000/opening", "/app/g/00000000-0000-0000-0000-000000000000/claims", "/app/g/00000000-0000-0000-0000-000000000000/meetings/00000000-0000-0000-0000-000000000000/receipts", "/app/g/00000000-0000-0000-0000-000000000000/pots/00000000-0000-0000-0000-000000000000"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
});

test("member link pages are private and never cached", async ({ request }) => {
  const res = await request.get("/m/not-a-real-token");
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(res.headers()["referrer-policy"]).toBe("same-origin");
  expect(await res.text()).toContain("noindex");
});

test("automatic reminder job refuses callers without the secret", async ({ request }) => {
  expect((await request.get("/api/cron/reminders")).status()).toBe(401);
  expect((await request.get("/api/cron/reminders", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
});

test("exports and reminder links require sign-in", async ({ request }) => {
  const g = "00000000-0000-0000-0000-000000000000";
  for (const path of [`/app/g/${g}/export/ledger.csv`, `/app/g/${g}/reminders/send?m=${g}&d=2026-01-01&l=en`]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toContain("/login");
  }
});

test("public pages pass an automated accessibility scan (WCAG 2.1 AA) in all three languages", async ({ page, context }) => {
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  for (const lang of ["en", "fr", "pcm"]) {
    await context.addCookies([{ name: "nk_lang", value: lang, url: "http://localhost:3100" }]);
    for (const path of ["/", "/login", "/offline", "/m/not-a-real-token", "/privacy", "/contact", "/terms"]) {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(r.violations.map((v) => `${lang} ${path}: ${v.id}`)).toEqual([]);
    }
  }
});

test("sharing a private link requires sign-in", async ({ request }) => {
  const g = "00000000-0000-0000-0000-000000000000";
  const res = await request.get(`/app/g/${g}/links/send?m=${g}&l=en`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()["location"]).toContain("/login");
});

test("sign-in works even when the phone doesn't run scripts", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 360, height: 740 } });
  await ctx.addCookies([{ name: "nk_lang", value: "en", url: "http://localhost:3100" }]);
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.fill("#phone", "12345");
  await Promise.all([page.waitForURL(/e=phone/), page.click("form:has(#phone) button")]);
  await expect(page.locator(".error")).toContainText("valid phone number");
  await ctx.close();
});

test("privacy and contact pages are public, linked from the home page, and fit a 360px phone", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  await ctx.addCookies([{ name: "nk_lang", value: "fr", url: "http://localhost:3100" }]);
  const page = await ctx.newPage();
  await page.goto("/");
  await page.click("footer >> text=Confidentialité");
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.locator("h1")).toHaveText("Politique de confidentialité");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.click("footer >> text=Conditions");
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.locator("h1")).toHaveText("Conditions d’utilisation");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.click("footer >> text=Contact");
  await expect(page.locator('a[href="mailto:support@nkapbook.com"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await ctx.close();
});

test("an invite link remembers who invited this visitor and says so on the home page", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "nk_lang", value: "en", url: "http://localhost:3100" }]);
  const page = await ctx.newPage();
  await page.goto("/r/NKAP-9D5117");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("status").filter({ hasText: "Another njangi invited you" })).toBeVisible();
  expect((await ctx.cookies()).find((c) => c.name === "nk_ref")?.value).toBe("NKAP-9D5117");
  await ctx.close();
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await p2.goto("/r/not-a-code");
  expect((await other.cookies()).find((c) => c.name === "nk_ref")).toBeUndefined();
  await other.close();
});
