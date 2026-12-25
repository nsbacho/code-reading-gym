import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const { exercises } = JSON.parse(readFileSync("content/java/level-2.json", "utf8"));

/** Fills in every question on the screen from the answer key, or leaves the form blank. */
async function answer(page: Page, questions: any[], right: boolean) {
  if (right) {
    for (const [i, q] of questions.entries()) {
      const item = page.locator(".questions > li").nth(i);
      const key = q.answer;
      if (key.kind === "explain") await item.getByRole("textbox").fill(key.model);
      if (key.kind === "output") await item.getByRole("textbox").fill(key.expected);
      if (key.kind === "cases") {
        for (const [r, row] of key.rows.entries()) {
          const entry = item.locator(".cases li").nth(r);
          if (row.throws) await entry.getByRole("button").click();
          else await entry.getByRole("textbox").fill(row.expected);
        }
      }
      if (key.kind === "trace") {
        for (const [r, row] of key.rows.entries()) {
          if (r > 0) await item.getByRole("button", { name: "Add row" }).click();
          for (const [c, cell] of row.entries()) await item.getByLabel(`${key.columns[c]}, row ${r + 1}`, { exact: true }).fill(cell);
        }
      }
    }
  }
  await page.getByRole("button", { name: "Submit answers" }).click();
  if (!right) await page.getByRole("button", { name: "Submit anyway" }).click();
  await expect(page.getByRole("heading", { name: "Takeaway" })).toBeVisible();
  const choice = right ? "Correct" : "Missed it";
  for (const button of await page.locator(".rate").getByRole("button", { name: choice, exact: true }).all()) await button.click();
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
});

test("a whole round, from the first exercise to the summary", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Practice/ }).click();
  for (const [i, exercise] of exercises.entries()) {
    await expect(page.getByRole("heading", { level: 1, name: exercise.title })).toBeVisible();
    await noSidewaysScroll(page);
    await answer(page, exercise.questions, i !== 2);
    await noSidewaysScroll(page);
    await page.getByRole("button", { name: i === 7 ? "See how the round went" : "Next exercise" }).click();
  }
  await expect(page.getByRole("heading", { name: "7 of 8 fully correct" })).toBeVisible();
});

test("a missed exercise comes back the next day and clears", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 4, 20));
  const [exercise] = exercises;
  await page.goto(`/#/do/${exercise.id}/main`);
  await answer(page, exercise.questions, false);
  await expect(page.getByText(/follow-up with different code will be ready/)).toBeVisible();
  await page.goto("/#/");
  await expect(page.getByRole("button", { name: "Try a follow-up" })).toHaveCount(0);
  await page.clock.setFixedTime(new Date(2027, 0, 5, 7));
  await page.reload();
  await page.getByRole("button", { name: "Try a follow-up" }).click();
  await answer(page, exercise.followUp.questions, true);
  await expect(page.getByText("That clears it from your Mistakes list.")).toBeVisible();
});

test("drafts and unrated answers survive closing the app", async ({ page }) => {
  const [exercise] = exercises;
  await page.goto(`/#/do/${exercise.id}/main`);
  await page.getByRole("textbox").first().fill("7 4");
  await page.reload();
  await expect(page.getByRole("textbox").first()).toHaveValue("7 4");
  await page.getByRole("button", { name: "Submit answers" }).click();
  await page.getByRole("button", { name: "Submit anyway" }).click();
  await expect(page.getByText(exercise.questions[0].answer.commonWrong[0].why)).toBeVisible();
  await page.goto("/#/");
  await page.reload();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/^Rate \d written answer/)).toBeVisible();
});

test("copying for a chat, and flagging a problem", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const exercise = exercises[1];
  await page.goto(`/#/do/${exercise.id}/main`);
  await answer(page, exercise.questions, true);
  await page.getByRole("button", { name: "Copy for chat" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(exercise.questions[1].prompt);
  await page.getByRole("button", { name: "Flag a problem" }).click();
  await page.getByLabel("What's wrong or confusing?").fill("Unclear prompt");
  await page.getByRole("button", { name: "Save flag" }).click();
  await page.goto("/#/flags");
  await expect(page.getByText("Unclear prompt")).toBeVisible();
});

test("the code can be brought back while answering", async ({ page, isMobile }) => {
  test.skip(!isMobile, "On a wide screen the code stays beside the questions.");
  await page.goto(`/#/do/${exercises[2].id}/main`);
  await page.getByRole("button", { name: "Submit answers" }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Show code" }).click();
  await expect(page.getByRole("dialog").getByLabel("Java code")).toBeVisible();
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("the app opens with no connection", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: /^Practice/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: exercises[0].title })).toBeVisible();
  expect(await page.evaluate(() => document.fonts.check('16px "JetBrains Mono Variable"'))).toBe(true);
});
