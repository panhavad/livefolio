import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { findBrowser } from "../server/snapshot.js";
import { startServer, uniqueEmail } from "./support/server.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");
const shotsDir = path.join(root, "test-reports", "screenshots");
const browserPath = findBrowser();
const skip = !existsSync(path.join(distDir, "index.html"))
  ? "run `npm run build` first"
  : !browserPath ? "no Chrome, Chromium, or Edge found (set CHROME_PATH)" : false;

// ©, ® and ™ are ordinary typography; everything else pictographic counts as an emoji.
const EMOJI = /(?![\u00a9\u00ae\u2122])[\p{Extended_Pictographic}\p{Emoji_Presentation}]/u;

describe("UI end-to-end (production build in a real browser)", { skip, timeout: 180_000 }, () => {
  let app;
  let browser;
  let page;
  let version;
  const consoleErrors = [];

  const shot = (name) => page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
  const visibleText = () => page.evaluate(() => document.body.innerText);
  // Every visible text input, select, and textarea must have an icon inside or beside it.
  const fieldsWithoutIcons = (scope) => page.evaluate((selector) => {
    const fields = [...document.querySelectorAll(`${selector} input, ${selector} select, ${selector} textarea`)]
      .filter((el) => el.type !== "file" && el.type !== "hidden" && el.offsetParent !== null);
    return {
      total: fields.length,
      missing: fields.filter((el) => !el.parentElement.querySelector(":scope > .icon-field-icon")).map((el) => el.outerHTML.slice(0, 80)),
    };
  }, scope);
  const clickByText = (selector, text) => page.evaluate((sel, label) => {
    const el = [...document.querySelectorAll(sel)].find((node) => node.textContent.trim().startsWith(label) && node.offsetParent !== null);
    if (!el) throw new Error(`No ${sel} "${label}"`);
    el.click();
  }, selector, text);

  before(async () => {
    await mkdir(shotsDir, { recursive: true });
    app = await startServer({ distDir });
    version = (await fetch(`${app.base}/api/version`).then((r) => r.json())).version;
    browser = await puppeteer.launch({
      executablePath: browserPath,
      headless: true,
      // CI runners can't create Chrome's sandbox; local runs keep it.
      args: ["--no-first-run", "--no-default-browser-check", ...(process.env.CI ? ["--no-sandbox"] : [])],
    });
    page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 900 });
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    page.on("console", (message) => message.type() === "error" && consoleErrors.push(message.text()));
  });

  after(async () => {
    await browser?.close();
    await app?.close();
  });

  test("landing page shows the app version and contains no emojis", async () => {
    await page.goto(app.base, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".landing-footer .app-version");
    const shown = await page.$eval(".landing-footer .app-version", (el) => el.textContent);
    assert.equal(shown, `v${version}`);
    assert.doesNotMatch(await visibleText(), EMOJI);
    await shot("01-landing-light");
  });

  test("light/dark mode can be switched and is remembered", async () => {
    assert.equal(await page.$(".landing.theme-dark"), null);
    await page.click(".landing-nav .appearance-toggle");
    await page.waitForSelector(".landing.theme-dark");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".landing.theme-dark");
    await shot("02-landing-dark");
  });

  test("login page shows the app version and an icon in every field", async () => {
    await clickByText(".nav-actions button", "Log in");
    await page.waitForSelector(".auth-modal");
    const shown = await page.$eval(".auth-modal .app-version", (el) => el.textContent);
    assert.equal(shown, `v${version}`);
    const { total, missing } = await fieldsWithoutIcons(".auth-modal");
    assert.equal(total, 2);
    assert.deepEqual(missing, []);
    assert.doesNotMatch(await visibleText(), EMOJI);
    await shot("03-login-dark");
  });

  test("new accounts get the onboarding tour on first login", async () => {
    await clickByText(".auth-switch button", "Create an account");
    await page.waitForSelector('input[autocomplete="name"]');
    const { missing } = await fieldsWithoutIcons(".auth-modal");
    assert.deepEqual(missing, []);
    await page.type('input[autocomplete="name"]', "Tour Tester");
    await page.type('input[type="email"]', uniqueEmail());
    await page.type('input[autocomplete="new-password"]', "correct-horse-42");
    await page.click('.auth-modal button[type="submit"]');
    await page.waitForSelector(".tour-layer");
    assert.equal(await page.$eval("#tour-title", (el) => el.textContent), "Welcome to your studio");
    // The studio keeps the dark appearance chosen before signing up.
    assert.ok(await page.$(".dashboard.studio-dark"));
    await page.click("[data-tour-primary]");
    await page.waitForSelector(".tour-spotlight");
    const { spot, target } = await page.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      return { spot: box(document.querySelector(".tour-spotlight")), target: box(document.querySelector('[data-tour="add-project"]')) };
    });
    assert.ok(spot.left <= target.left && spot.top <= target.top && spot.right >= target.right && spot.bottom >= target.bottom, "spotlight surrounds Add project");
    await shot("04-onboarding-tour");
  });

  test("finishing the tour is remembered across reloads", async () => {
    while (await page.$eval("#tour-title", (el) => el.textContent).catch(() => null) !== "Revisit this tour") {
      await page.click("[data-tour-primary]");
    }
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/portfolio") && response.request().method() === "PUT");
    await page.click("[data-tour-primary]");
    assert.equal((await saved).status(), 200);
    assert.equal(await page.$(".tour-layer"), null);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".dashboard");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(await page.$(".tour-layer"), null);
  });

  test("the tour can be revisited anytime", async () => {
    await clickByText(".sidebar-footer button", "Product tour");
    await page.waitForSelector(".tour-layer");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".tour-layer"));
    await page.click('header [aria-label="Take the product tour"]');
    await page.waitForSelector(".tour-layer");
    await page.keyboard.press("Escape");
  });

  test("studio shows the version and every field has an icon", async () => {
    assert.equal(await page.$eval(".sidebar-version", (el) => el.textContent), `v${version}`);
    const publicCard = await fieldsWithoutIcons(".public-page-card");
    assert.deepEqual(publicCard.missing, []);
    const slugIcon = await page.$(".slug-field > .icon-field-icon");
    assert.ok(slugIcon);
    await page.click('[data-tour="add-project"]');
    await page.waitForSelector(".project-editor");
    const editor = await fieldsWithoutIcons(".project-editor");
    assert.equal(editor.total, 5);
    assert.deepEqual(editor.missing, []);
    await shot("05-studio-editor-dark");
    await clickByText(".project-editor .text-button", "Cancel");
    await clickByText(".sidebar nav button", "Profile");
    await page.waitForSelector(".panel-page .form-card");
    const profile = await fieldsWithoutIcons(".panel-page");
    assert.equal(profile.total, 5);
    assert.deepEqual(profile.missing, []);
    assert.doesNotMatch(await visibleText(), EMOJI);
  });

  test("studio can switch to light mode", async () => {
    await page.click('[data-tour="appearance"]');
    await page.waitForFunction(() => !document.querySelector(".dashboard.studio-dark"));
    await clickByText(".sidebar nav button", "Projects");
    await shot("06-studio-light");
  });

  test("an open studio offers a reload as soon as the server is updated", async () => {
    await page.setRequestInterception(true);
    const onRequest = (request) => {
      if (new URL(request.url()).pathname === "/api/version") {
        request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ version: "9999.12.31-next" }) });
      } else request.continue();
    };
    page.on("request", onRequest);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForSelector(".update-banner");
    await shot("07-update-available");
    page.off("request", onRequest);
    await page.setRequestInterception(false);
  });

  test("the landing page theme toggle is saved to the account when signed in", async () => {
    await page.goto(app.base, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".landing-nav .appearance-toggle");
    const before = (await page.evaluate(() => fetch("/api/auth/session").then((r) => r.json()))).data.studioDark;
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/portfolio") && response.request().method() === "PUT");
    await page.click(".landing-nav .appearance-toggle");
    assert.equal((await saved).status(), 200);
    const after = (await page.evaluate(() => fetch("/api/auth/session").then((r) => r.json()))).data.studioDark;
    assert.equal(after, !before);
    assert.equal(Boolean(await page.$(".landing.theme-dark")), after);
  });

  test("pages reload onto a new build at most once, and never while the login form is open", async () => {
    await page.evaluate(() => fetch("/api/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    let fakeVersion = null;
    let navigations = 0;
    const onRequest = (request) => {
      if (fakeVersion && new URL(request.url()).pathname === "/api/version") {
        request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ version: fakeVersion }) });
      } else request.continue();
    };
    const onNavigate = (frame) => frame === page.mainFrame() && (navigations += 1);
    await page.setRequestInterception(true);
    page.on("request", onRequest);
    page.on("framenavigated", onNavigate);
    try {
      // A server that keeps reporting another build: one reload, then a banner instead of a loop.
      await page.goto(app.base, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => sessionStorage.clear());
      navigations = 0;
      fakeVersion = "9999.01.01-loop";
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.waitForSelector(".update-banner", { timeout: 15_000 });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      assert.equal(navigations, 1);

      // With the login form open, typed input is never thrown away by a reload.
      fakeVersion = null;
      await page.goto(app.base, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => sessionStorage.clear());
      await clickByText(".nav-actions button", "Log in");
      await page.waitForSelector(".auth-modal");
      await page.type('.auth-modal input[type="email"]', "typing@example.com");
      navigations = 0;
      fakeVersion = "9999.01.02-form";
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.waitForSelector(".update-banner");
      assert.equal(navigations, 0);
      assert.equal(await page.$eval('.auth-modal input[type="email"]', (el) => el.value), "typing@example.com");
    } finally {
      page.off("request", onRequest);
      page.off("framenavigated", onNavigate);
      await page.setRequestInterception(false);
    }
  });

  test("the production build runs under the Content-Security-Policy without violations", () => {
    const violations = consoleErrors.filter((text) => /Content Security Policy|Refused to/i.test(text));
    assert.deepEqual(violations, []);
  });
});
