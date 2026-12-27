import { readFileSync } from "node:fs";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { ProgressRecord } from "../server/src/record";
import { recordStorage } from "../tests/record-storage.mjs";

const { snippets } = JSON.parse(readFileSync("content/java/level-2.json", "utf8"));
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };

/** Stands in for the server: the real progress record, shared by every device in a test. */
function standIn() {
  const record = new ProgressRecord({ storage: recordStorage() });
  const server = { online: true, passcode: "Bearer open%20sesame", requests: 0, connect: async (page: Page) => {
    await page.route("https://feedback.test/**", async (route) => {
      if (!server.online) return route.abort();
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (!route.request().url().endsWith("/sync")) return route.fulfill({ status: 502, json: {}, headers });
      server.requests++;
      if (await route.request().headerValue("authorization") !== server.passcode) return route.fulfill({ status: 401, json: {}, headers });
      await route.fulfill({ json: { person: "owner", ai: true, ...record.sync(route.request().postDataJSON()) }, headers });
    });
  } };
  return server;
}
type Server = ReturnType<typeof standIn>;

async function device(browser: Browser, server: Server) {
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (error) => { throw error; });
  await server.connect(page);
  await page.goto("/");
  return page;
}
async function turnOn(page: Page, passcode = "open sesame") {
  await page.goto("/#/ai");
  await page.getByLabel("Passcode").fill(passcode);
  await page.getByRole("button", { name: /Turn on|Save passcode/ }).click();
}
/** Answers the next question by leaving it blank, and rates it if needed. */
async function answerNext(page: Page) {
  await page.goto("/#/practice");
  await page.getByRole("button", { name: /Start the round|Next question/ }).click();
  await page.getByRole("button", { name: "Check my answer" }).click();
  await page.getByRole("button", { name: "Check it anyway" }).click();
  await expect(page.getByRole("heading", { name: "Takeaway" })).toBeVisible();
  const rate = page.getByRole("button", { name: "Missed it", exact: true });
  if (await rate.count()) await rate.click();
}
const mark = (page: Page) => page.locator("a.sync-mark");
const line = (page: Page) => page.locator(".sync");
const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });

test("devices share their progress, and show that they have synced", async ({ browser }) => {
  const server = standIn();
  const mac = await device(browser, server);
  await expect(mark(mac)).toHaveText("Turn on sync");
  await answerNext(mac);
  await answerNext(mac);
  await expect(mark(mac)).toHaveCount(0);
  expect(server.requests).toBe(0);
  await turnOn(mac);
  await expect(mark(mac)).toHaveText("Synced");

  const pad = await device(browser, server);
  await answerNext(pad); // The same question as the first one on the Mac.
  await turnOn(pad);
  await expect(line(pad)).toContainText("2 answers came from your other devices.");
  await pad.goto("/#/");
  await expect(mark(pad)).toHaveText(/Synced at \d/);
  await pad.goto("/#/stats");
  await expect(pad.getByRole("link", { name: /Past answers/ })).toContainText("3");
  await pad.goto("/#/practice");
  await expect(pad.locator(".round .badge")).toHaveCount(2);
  await pad.getByRole("button", { name: "Next question" }).click();
  await expect(pad.getByRole("heading", { level: 1, name: snippets[2].title })).toBeVisible();

  // The Mac answers the question that is open on the iPad.
  await answerNext(mac);
  await expect(mark(mac)).toHaveText("Synced");
  await comeBack(pad);
  await expect(pad.getByText("You've already answered this question on another device.")).toBeVisible();
  await pad.getByRole("link", { name: "go to the next question" }).click();
  await expect(pad.locator(".round .badge")).toHaveCount(3);
  await comeBack(mac);
  await expect(line(mac)).toHaveCount(0);
  await mac.goto("/#/");
  await expect(mark(mac)).toContainText("Synced at");
  await mac.goto("/#/stats");
  await expect(mac.getByRole("link", { name: /Past answers/ })).toContainText("4");
});

test("answers given offline are kept and sync later", async ({ browser }) => {
  const server = standIn();
  const phone = await device(browser, server);
  await turnOn(phone);
  await expect(mark(phone)).toHaveText("Synced");
  server.online = false;
  await answerNext(phone);
  await expect(mark(phone)).toHaveText("Not synced");
  await phone.reload();
  await phone.goto("/#/");
  await expect(mark(phone)).toHaveText("Not synced");
  await mark(phone).click();
  await expect(line(phone)).toContainText("You may be offline. 1 change is saved here and will sync later. Last synced at");
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  server.online = true;
  await phone.getByRole("button", { name: "Sync now" }).click();
  await expect(line(phone)).toContainText("Synced at");
  const mac = await device(browser, server);
  await turnOn(mac);
  await expect(line(mac)).toContainText("1 answer came from your other devices.");
});

test("a wrong passcode is explained, and turning sync off stops it", async ({ browser }) => {
  const server = standIn();
  const page = await device(browser, server);
  await turnOn(page, "guess");
  await expect(line(page)).toContainText("Not synced. The passcode isn't right.");
  await turnOn(page);
  await expect(line(page)).toContainText("Synced at");
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(line(page)).toHaveCount(0);
  await expect(page.getByText("Sync and AI feedback are off.")).toBeVisible();
  const before = server.requests;
  await answerNext(page);
  await page.waitForTimeout(1500);
  expect(server.requests).toBe(before);
});

test("removing a flag removes it on the other device", async ({ browser }) => {
  const server = standIn();
  const [mac, pad] = [await device(browser, server), await device(browser, server)];
  await mac.goto("/#/do/trim-ends.two-letters/main");
  await mac.getByRole("button", { name: "Flag a problem" }).click();
  await mac.getByLabel("What's wrong or confusing?").fill("Unclear");
  await mac.getByRole("button", { name: "Save flag" }).click();
  await turnOn(mac);
  await expect(mark(mac)).toHaveText("Synced");
  await turnOn(pad);
  await pad.goto("/#/flags");
  await pad.getByRole("button", { name: "Remove" }).click();
  await expect(mark(pad)).toHaveText("Syncing…");
  await expect(mark(pad)).toHaveText("Synced");
  await mac.goto("/#/flags");
  await expect(mac.getByText("Unclear")).toBeVisible();
  await comeBack(mac);
  await expect(mac.getByText("Unclear")).toHaveCount(0);
});

test("a rating reaches the other device", async ({ browser }) => {
  const server = standIn();
  const [mac, pad] = [await device(browser, server), await device(browser, server)];
  await answerNext(mac);
  await mac.getByRole("button", { name: "Drop", exact: true }).click();
  await mac.getByLabel("Add a note (optional)").fill("Too easy");
  await turnOn(mac);
  await expect(mark(mac)).toHaveText("Synced");
  await turnOn(pad);
  await expect(mark(pad)).toHaveText("Synced");
  await pad.goto("/#/past");
  await expect(pad.getByText(/rated Drop$/)).toBeVisible();
  await pad.getByRole("list").getByRole("link").click();
  await expect(pad.getByLabel("Add a note (optional)")).toHaveValue("Too easy");
});
