import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

const { snippets } = JSON.parse(readFileSync("content/java/level-2.json", "utf8"));
const archive = JSON.parse(readFileSync("content/archive/level-2-first-version.json", "utf8")).exercises;
const find = (snippet: string, id: string) => snippets.find((s: any) => s.id === snippet).questions.find((q: any) => q.id === id);

/** Fills in the question on the screen from the answer key, or leaves it blank. */
async function answer(page: Page, question: any, right: boolean) {
  const item = page.locator(".questions > li");
  await expect(item).toHaveCount(1);
  const key = question.answer;
  if (right) {
    if (key.kind === "explain") await item.getByRole("textbox").fill(key.model);
    if (key.kind === "output") await item.getByRole("textbox").fill(key.expected);
    if (key.kind === "value") {
      if (key.throws) await item.getByRole("button", { name: "Error" }).click();
      else await item.getByRole("textbox").fill(key.expected);
    }
    if (key.kind === "trace") {
      for (const [r, row] of key.rows.entries()) {
        if (r > 0) await item.getByRole("button", { name: "Add row" }).click();
        for (const [c, cell] of row.entries()) await item.getByLabel(`${key.columns[c]}, row ${r + 1}`, { exact: true }).fill(cell);
      }
    }
  }
  await page.getByRole("button", { name: "Check my answer" }).click();
  if (!right) await page.getByRole("button", { name: "Check it anyway" }).click();
  await expect(page.getByRole("heading", { name: "Takeaway" })).toBeVisible();
  if (key.kind === "explain") await page.locator(".rate").getByRole("button", { name: right ? "Correct" : "Missed it", exact: true }).click();
}

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => { throw error; });
});

test("every round, with the code coming back and changing", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.getByRole("link", { name: "Practice" }).click();
  // The first round of each set of eight comes first. Then the sets come back, one after the other.
  const sets = Array.from({ length: snippets.length / 8 }, (_, set) => set);
  const order = [...sets.map((set) => [set, 0]), ...sets.flatMap((set) => [[set, 1], [set, 2]])] as [number, number][];
  for (const [round, [set, turn]] of order.entries()) {
    const look = ["New code", "Second look", "Third look"][turn]!;
    await expect(page.getByRole("heading", { name: `${look}, question 1 of 8` })).toBeVisible();
    await expect(page.getByText(`${round * 8} of ${snippets.length * 3} questions answered`)).toBeVisible();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    for (let i = 0; i < 8; i++) {
      const snippet = snippets[set * 8 + (turn * 3 + i) % 8];
      const question = snippet.questions[turn];
      await expect(page.getByRole("heading", { level: 1, name: snippet.title })).toBeVisible();
      await expect(page.getByText("Something is different this time.")).toHaveCount(question.change && turn > 0 ? 1 : 0);
      await noSidewaysScroll(page);
      for (const box of await page.locator(".code").all()) expect(await box.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
      await answer(page, question, i !== 2);
      await noSidewaysScroll(page);
      await page.getByRole("button", { name: i === 7 ? "See your results" : "Next question" }).click();
    }
    await expect(page.getByRole("heading", { name: "7 of 8 correct" })).toBeVisible();
    await expect(page.getByText("Next comes new code.")).toHaveCount(round < sets.length - 1 ? 1 : 0);
    await expect(page.locator(".eyebrow")).toHaveText(look);
    await expect(page.getByText(/\bround\b/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Back to Practice" }).click();
  }
  await expect(page.getByText("You've answered every level 2 question.")).toBeVisible();
});

// One test for each set of eight snippets, so that they can run side by side.
for (let set = 0; set < snippets.length / 8; set++) test(`every Go deeper question and follow-up in set ${set + 1} works`, async ({ page }) => {
  test.setTimeout(180_000);
  for (const snippet of snippets.slice(set * 8, (set + 1) * 8)) {
    await page.goto(`/#/do/${snippet.id}.follow-up/main`);
    await expect(page.locator(".code").first()).toBeVisible();
    for (const box of await page.locator(".code").all()) expect(await box.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
    await answer(page, snippet.followUp.question, true);
    await noSidewaysScroll(page);
    for (const question of snippet.questions) {
      await page.goto(`/#/do/${snippet.id}.${question.id}/main`);
      await answer(page, question, true);
      await expect(page.getByRole("button", { name: /Next question|See your results|Back to Practice/ })).toBeVisible();
      await page.getByRole("button", { name: "Go deeper with this code" }).click();
      await answer(page, question.deeper, true);
      await noSidewaysScroll(page);
      await expect(page.getByRole("button", { name: "Go deeper with this code" })).toHaveCount(0);
    }
  }
});

test("a missed question comes back the next day and clears", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 4, 20));
  const [snippet] = snippets;
  await page.goto(`/#/do/${snippet.id}.${snippet.questions[0].id}/main`);
  await answer(page, snippet.questions[0], false);
  await expect(page.getByText(/follow-up with different code will be ready/)).toBeVisible();
  await page.goto("/#/");
  await expect(page.getByRole("link", { name: "Follow-ups" })).toContainText(/Next one .*5/);
  await page.goto("/#/follow-ups");
  await expect(page.getByRole("button", { name: "Try follow-up" })).toHaveCount(0);
  await page.clock.setFixedTime(new Date(2027, 0, 5, 7));
  await page.goto("/#/");
  await page.reload();
  await expect(page.getByRole("link", { name: "Follow-ups" })).toContainText("1 ready");
  await page.getByRole("link", { name: "Follow-ups" }).click();
  await page.getByRole("button", { name: "Try follow-up" }).click();
  await answer(page, snippet.followUp.question, true);
  await expect(page.getByText("That clears it from your follow-ups.")).toBeVisible();
});

test("something answered correctly comes back for review a week later", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 4, 20));
  const [first, second] = snippets;
  for (const snippet of [first, second]) {
    await page.goto(`/#/do/${snippet.id}.${snippet.questions[0].id}/main`);
    await answer(page, snippet.questions[0], true);
  }
  await page.goto("/#/");
  await expect(page.getByRole("link", { name: "Follow-ups" })).toContainText(/Next one .*11/);
  await page.goto("/#/follow-ups");
  await expect(page.getByText(/Next review .*11/)).toBeVisible();
  await page.clock.setFixedTime(new Date(2027, 0, 11, 7));
  await page.goto("/#/");
  await page.reload();
  await expect(page.getByRole("link", { name: "Follow-ups" })).toContainText("2 to review");
  await noSidewaysScroll(page);
  await page.getByRole("link", { name: "Follow-ups" }).click();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Try review" }).first().click();
  await expect(page.locator(".eyebrow")).toContainText("review");
  await answer(page, first.followUp.question, true);
  await expect(page.getByText("It goes to the back of the line for review.")).toBeVisible();
  await page.getByRole("button", { name: "Next review" }).click();
  await answer(page, second.followUp.question, false);
  await expect(page.getByText(/This will come back as a follow-up .*12/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Next review" })).toHaveCount(0);
  await page.goto("/#/");
  await expect(page.getByRole("link", { name: "Follow-ups" })).toContainText(/Next one .*12/);
});

test("a review can be brought up right away, again and again", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 4, 20));
  const [snippet] = snippets;
  await page.goto("/#/follow-ups");
  await expect(page.getByRole("button", { name: "Review one now" })).toHaveCount(0);
  await page.goto(`/#/do/${snippet.id}.${snippet.questions[0].id}/main`);
  await answer(page, snippet.questions[0], true);
  await page.goto("/#/follow-ups");
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Review one now" }).click();
  await answer(page, snippet.followUp.question, true);
  await page.getByRole("button", { name: "Review another now" }).click();
  await expect(page.locator(".eyebrow")).toContainText("review");
  await page.clock.setFixedTime(new Date(2027, 0, 4, 20, 30)); // Reviews come back in the order they were answered.
  await answer(page, snippet.questions[0].deeper, true); // It hasn't been tried before.
  await page.getByRole("button", { name: "Review another now" }).click();
  await page.clock.setFixedTime(new Date(2027, 0, 4, 21));
  await answer(page, snippet.questions[0], true);
  await expect(page.getByRole("button", { name: "See your results" })).toHaveCount(0);
  await page.getByRole("button", { name: "Review another now" }).click();
  await answer(page, snippet.followUp.question, false);
  await expect(page.getByText(/This will come back as a follow-up .*5/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Review another now" })).toHaveCount(0);
  await page.goto("/#/");
  await expect(page.getByRole("link", { name: "Stats" })).toContainText("1 of 1 correct");
});

test("progress from the first version of the app is kept", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 5, 7));
  const rating = (verdict: string, by: string) => ({ verdict, by, at: "2027-01-04T10:00:00.000Z" });
  const saved = {
    version: 1, level: null,
    attempts: [
      {
        id: "old-1", exerciseId: "branch-order", part: "main", submittedAt: "2027-01-04T10:00:00.000Z",
        answers: { output: { kind: "output", text: "7 4" }, branches: { kind: "output", text: "2 1 3" }, order: { kind: "explain", text: "My old words" } },
        ratings: { output: rating("missed", "app"), branches: rating("correct", "app"), order: rating("correct", "self") },
      },
      {
        id: "old-2", exerciseId: "new-highs", part: "main", submittedAt: "2027-01-04T10:05:00.000Z",
        answers: { trace: { kind: "trace", rows: [["1", "5", "0"]] }, purpose: { kind: "explain", text: "Not rated yet" }, equal: { kind: "output", text: "9 3" } },
        ratings: { trace: rating("missed", "app"), equal: rating("correct", "app") },
      },
    ],
    drafts: { "account-update/main": { output: { kind: "output", text: "30" } } },
    flags: [{ id: "f", exerciseId: "branch-order", part: "main", note: "Confusing", at: "2027-01-04T10:00:00.000Z" }],
  };
  await page.addInitScript((text) => { if (!localStorage.getItem("code-reading-gym/progress")) localStorage.setItem("code-reading-gym/progress", text); }, JSON.stringify(saved));
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Practice" })).toContainText("1 answer to rate");
  await page.goto("/#/practice");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Not rated yet")).toBeVisible();
  await page.locator(".rate").getByRole("button", { name: "Correct", exact: true }).click();
  await page.goto("/#/past");
  await page.getByRole("link", { name: archive[0].title }).click();
  await expect(page.getByText("My old words")).toBeVisible();
  await expect(page.locator(".questions > li")).toHaveCount(3);
  await page.goto("/#/flags");
  await expect(page.getByText(archive[0].title)).toBeVisible();
  await page.goto("/#/follow-ups");
  await expect(page.getByRole("button", { name: "Try follow-up" })).toHaveCount(2);
  await page.goto("/#/practice");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("code-reading-gym/progress")!));
  expect(after.attempts).toHaveLength(2);
  expect(after.attempts[0]).toEqual(saved.attempts[0]);
});

test("drafts and unrated answers survive closing the app", async ({ page }) => {
  const question = find("shared-pairs", "call");
  await page.goto("/#/do/shared-pairs.call/main");
  await page.getByRole("textbox").fill("0");
  await page.reload();
  await expect(page.getByRole("textbox")).toHaveValue("0");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.locator(".note")).toHaveText(question.answer.commonWrong[0].why.replaceAll("`", ""));
  await page.goto("/#/do/shared-pairs.purpose/main");
  await page.getByRole("textbox").fill("It counts equal pairs.");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await page.goto("/#/practice");
  await page.reload();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Rate your answer to finish.")).toBeVisible();
});

test("copying for a chat, and flagging a problem", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const question = find("trim-ends", "two-letters");
  await page.goto("/#/do/trim-ends.two-letters/main");
  await answer(page, question, true);
  await page.getByRole("button", { name: "Copy for chat" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(question.prompt);
  await expect(page.getByRole("button", { name: "Flag a problem" })).toHaveCount(0);
  await page.goto("/#/do/trim-ends.two-letters/main");
  await page.getByRole("button", { name: "Flag a problem" }).click();
  await expect(page.getByLabel("What's wrong or confusing?")).toHaveAttribute("autocapitalize", "none");
  await page.getByLabel("What's wrong or confusing?").fill("Unclear prompt");
  await page.getByRole("button", { name: "Save flag" }).click();
  await page.goto("/#/flags");
  await expect(page.getByText("Unclear prompt")).toBeVisible();
  await page.getByRole("button", { name: "Copy all" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\(trim-ends\.two-letters, #[0-9a-f]{8}\): Unclear prompt$/);
});

test("rating a question takes one tap, and a dropped one doesn't come back", async ({ page }) => {
  const [first] = snippets;
  await page.goto(`/#/do/${first.id}.${first.questions[0].id}/main`);
  await expect(page.getByRole("group", { name: "Rate this question" })).toHaveCount(0);
  await answer(page, first.questions[0], true);
  const rating = page.getByRole("group", { name: "Rate this question" });
  const button = (name: string) => rating.getByRole("button", { name, exact: true });
  await button("Unclear").click();
  await expect(rating.getByRole("status")).toHaveText("This question stays away until it has been reworded.");
  await expect(rating.getByLabel("Add a note (optional)")).toHaveAttribute("autocapitalize", "none");
  await rating.getByLabel("Add a note (optional)").fill("Which array?");
  await noSidewaysScroll(page);
  await page.reload();
  await expect(rating.getByLabel("Add a note (optional)")).toHaveValue("Which array?");
  await button("Drop").click();
  await expect(button("Drop")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Unclear")).toHaveAttribute("aria-pressed", "false");
  const feedback = page.url();
  await page.goto("/#/past");
  await expect(page.getByText(/rated Drop$/)).toBeVisible();
  // Its follow-up and Go deeper question are rated apart from it, so they still come up.
  for (const next of [first.followUp.question, first.questions[0].deeper]) {
    await page.goto("/#/follow-ups");
    await page.getByRole("button", { name: "Review one now" }).click();
    await answer(page, next, true);
    await button("Drop").click();
  }
  await page.goto("/#/follow-ups");
  await expect(page.getByRole("button", { name: "Review one now" })).toHaveCount(0);
  await page.goto("/#/");
  await expect(page.getByRole("link", { name: "Stats" })).toContainText("1 of 1 correct");
  await page.goto(feedback);
  await button("Drop").click();
  await expect(rating.getByRole("status")).toHaveText("");
  await page.goto("/#/follow-ups");
  await expect(page.getByRole("button", { name: "Review one now" })).toBeVisible();
});

test("dropping a missed follow-up doesn't claim that it was answered correctly", async ({ page }) => {
  const [first] = snippets;
  await page.goto(`/#/do/${first.id}.${first.questions[0].id}/main`);
  await answer(page, first.questions[0], false);
  await page.goto(`/#/do/${first.id}.follow-up/main`);
  await answer(page, first.followUp.question, false);
  await expect(page.getByText(/This will come back as a follow-up/)).toBeVisible();
  await page.getByRole("button", { name: "Drop", exact: true }).click();
  await expect(page.getByText(/This will come back as a follow-up|That clears it|You still have it/)).toHaveCount(0);
});

test("an added first capital counts as correct, and the feedback says so", async ({ page }) => {
  const note = page.getByText("You have a capital first letter where the exact answer has a lowercase one.");
  const { expected } = find("word-change", "prints").answer;
  await page.goto("/#/do/word-change.prints/main");
  await page.getByRole("textbox").fill(expected[0].toUpperCase() + expected.slice(1));
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.locator(".badge")).toHaveText("Correct");
  await expect(note).toBeVisible();
  await noSidewaysScroll(page);
});

test("the code can be brought back while reading the feedback", async ({ page, isMobile }) => {
  test.skip(!isMobile, "On a wide screen the code stays beside the question.");
  await page.goto("/#/do/shared-pairs.purpose/main");
  await answer(page, find("shared-pairs", "purpose"), true);
  await page.getByRole("button", { name: "Next question" }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Show code" }).click();
  await expect(page.getByRole("dialog").getByLabel("Java code")).toBeVisible();
  await page.getByRole("button", { name: "Back to the question" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("an icon shows its name when pointed at or held, and holding it doesn't press it", async ({ page }) => {
  await page.goto("/#/do/shared-pairs.purpose/main");
  const name = page.locator(".icon-name");
  const flag = page.getByRole("button", { name: "Flag a problem" });
  await flag.hover();
  await expect(name).toHaveText("Flag a problem");
  const { x, width } = (await name.boundingBox())!;
  expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.mouse.move(5, 400);
  await expect(name).toHaveCount(0);
  const hold = (time: number) => flag.evaluate(async (el, ms) => {
    const { left, top } = el.getBoundingClientRect();
    const send = (type: string) => el.dispatchEvent(new PointerEvent(type, { pointerType: "touch", bubbles: true, clientX: left + 9, clientY: top + 9 }));
    send("pointerdown");
    await new Promise((done) => setTimeout(done, ms));
    const shown = document.querySelector(".icon-name")?.textContent;
    send("pointerup");
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    return shown;
  }, time);
  expect(await hold(700)).toBe("Flag a problem");
  await expect(name).toHaveCount(0);
  await expect(page.getByLabel("What's wrong or confusing?")).toHaveCount(0);
  expect(await hold(50)).toBeUndefined();
  await expect(page.getByLabel("What's wrong or confusing?")).toBeVisible();
});

test("the app opens with no connection", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
  });
  await context.setOffline(true);
  await page.reload();
  // Every alphabet's file includes the space, which is what check() tests by default, so name some letters.
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px "Inter Variable"', "Practice"))).toBe(true);
  await page.getByRole("link", { name: "Practice" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: snippets[0].title })).toBeVisible();
  expect(await page.evaluate(() => document.fonts.check('16px "JetBrains Mono Variable"'))).toBe(true);
});

const written = "/#/do/filtered-average.purpose/main";
const reply = { verdict: "partly", right: "You saw that it is an `average`.", fix: "Only positive numbers count.", counterexample: "" };
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
async function turnOnAi(page: Page) {
  await page.goto("/#/");
  await page.getByRole("link", { name: /sync/i }).click();
  await page.getByLabel("Passcode").fill("open sesame");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("AI feedback is on.")).toBeVisible();
}

test("the AI checks a written answer, and the learner can overrule it", async ({ page }) => {
  const requests: any[] = [];
  await page.route("https://feedback.test/feedback", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    requests.push({ body: route.request().postDataJSON(), passcode: await route.request().headerValue("authorization") });
    await route.fulfill({ json: reply, headers: cors });
  });
  await turnOnAi(page);
  await page.goto(written);
  await expect(page.getByRole("textbox")).toHaveAttribute("autocapitalize", "none");
  await page.getByRole("textbox").fill("It gives the average.");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByRole("heading", { name: "What to fix" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Try this example" })).toHaveCount(0);
  await expect(page.locator(".badge")).toHaveText("Partly correct");
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Correct", exact: true }).click();
  await expect(page.locator(".badge")).toHaveText("Correct");
  await page.reload();
  await expect(page.getByText("Only positive numbers count.")).toBeVisible();
  await expect(page.locator(".badge")).toHaveText("Correct");
  expect(requests).toEqual([{ passcode: "Bearer open%20sesame", body: { item: "filtered-average.purpose", part: "main", question: "purpose", answer: "It gives the average." } }]);
});

test("a fully correct answer isn't described as partly right, and a missing fix is admitted", async ({ page }) => {
  let next = { verdict: "correct", right: "You saw that only positive numbers count.", fix: "", counterexample: "" };
  await page.route("https://feedback.test/feedback", (route) => route.request().method() === "OPTIONS"
    ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ json: next, headers: cors }));
  await turnOnAi(page);
  const check = async () => {
    await page.goto(written);
    await page.getByRole("textbox").fill("The average of the positive numbers.");
    await page.getByRole("button", { name: "Check my answer" }).click();
    await expect(page.getByText("You saw that only positive numbers count.")).toBeVisible();
  };
  await check();
  await expect(page.getByRole("heading", { name: "The AI found nothing to fix." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What you got right" })).toHaveCount(0);
  await page.goto("/#/");
  next = { ...next, verdict: "partly" };
  await check();
  await expect(page.getByRole("heading", { name: "What you got right" })).toBeVisible();
  await expect(page.getByText("The AI didn't say what was missing.")).toBeVisible();
});

test("handled flags are removed when the app opens, and newer ones on the same question stay", async ({ page }) => {
  const flag = (id: string, at: string, note: string) => ({ id, exerciseId: "starts-with-a.banana", part: "deeper", note, at });
  const saved = { version: 1, level: null, attempts: [], drafts: {}, flags: [flag("a", "2026-12-26T17:00:00.000Z", "Handled"), flag("b", "2026-12-28T10:00:00.000Z", "Still open")] };
  await page.addInitScript((text) => localStorage.setItem("code-reading-gym/progress", text), JSON.stringify(saved));
  await page.goto("/#/flags");
  await expect(page.getByText("Still open")).toBeVisible();
  await expect(page.getByText("Handled", { exact: true })).toHaveCount(0);
});

test("when the AI can't be reached, the learner can rate the answer or try again", async ({ page }) => {
  let online = false;
  await page.route("https://feedback.test/feedback", (route) => {
    if (!online) return route.abort();
    return route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ json: reply, headers: cors });
  });
  await turnOnAi(page);
  await page.goto(written);
  await page.getByRole("textbox").fill("It gives the average.");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("You may be offline.")).toBeVisible();
  await expect(page.getByText("Check your wording")).toBeVisible();
  await page.getByRole("button", { name: "Missed it" }).click();
  await expect(page.locator(".badge")).toHaveText("Missed");
  online = true;
  await page.getByRole("button", { name: "Try the AI again" }).click();
  await expect(page.getByText("Only positive numbers count.")).toBeVisible();
  await expect(page.locator(".badge")).toHaveText("Missed");
});

test("the app shows why the AI couldn't answer", async ({ page }) => {
  await page.route("https://feedback.test/feedback", (route) => route.request().method() === "OPTIONS"
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status: 502, json: { error: "Google didn't accept the server's AI key. (Error 400)" }, headers: cors }));
  await turnOnAi(page);
  await page.goto(written);
  await page.getByRole("textbox").fill("It gives the average.");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Google didn't accept the server's AI key. (Error 400)")).toBeVisible();
});

const chain = "/#/do/branch-order.chain/main";
/** Stands in for the feedback server. Each address has its own reply, and `sent` collects the requests. */
async function standIn(page: Page, replies: Record<string, () => object>) {
  const sent: { path: string; body: any }[] = [];
  await page.route("https://feedback.test/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(route.request().url()).pathname;
    if (path === "/sync") return route.abort(); // Tested in sync.spec.ts.
    sent.push({ path, body: route.request().postDataJSON() });
    await route.fulfill({ json: replies[path]!(), headers: cors });
  });
  return sent;
}

test("the AI responds to the thinking behind a marked answer, without changing the mark", async ({ page }) => {
  const thinking = { verdict: "missed", right: "", fix: "The first `if` runs, not the second.", counterexample: "With 7 it still prints 1." };
  const sent = await standIn(page, { "/reasoning": () => thinking });
  await turnOnAi(page);
  await page.goto(chain);
  await page.getByRole("button", { name: "Explain your thinking" }).click();
  await expect(page.getByLabel("Explain your thinking (optional)")).toHaveAttribute("autocapitalize", "none");
  await page.getByLabel("Explain your thinking (optional)").fill("12 is over 10, so the second one runs.");
  await page.reload();
  await expect(page.getByLabel("Explain your thinking (optional)")).toHaveValue("12 is over 10, so the second one runs.");
  await page.getByRole("textbox").first().fill("1");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByRole("heading", { name: "Your thinking doesn't fit the code." })).toBeVisible();
  await expect(page.locator(".badge")).toHaveText("Correct");
  await noSidewaysScroll(page);
  await page.reload();
  await expect(page.getByText("With 7 it still prints 1.")).toBeVisible();
  expect(sent).toEqual([{ path: "/reasoning", body: { item: "branch-order.chain", part: "main", question: "chain", answer: "1", verdict: "correct", thinking: "12 is over 10, so the second one runs." } }]);
  await page.goto(chain);
  await page.getByRole("button", { name: "Explain your thinking" }).click();
  await expect(page.getByLabel("Explain your thinking (optional)")).toHaveValue("");
});

test("the learner can ask about the code, more than once", async ({ page }) => {
  let number = 0;
  const sent = await standIn(page, { "/ask": () => ({ reply: `Reply ${++number} about \`else\`.` }) });
  await turnOnAi(page);
  await page.goto(chain);
  await page.getByRole("textbox").first().fill("6");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.locator(".badge")).toHaveText("Missed");
  await expect(page.getByRole("heading", { name: "Your thinking" })).toHaveCount(0);
  await page.getByRole("button", { name: "Ask about this" }).click();
  await expect(page.getByLabel("What do you want to know about this code?")).toHaveAttribute("autocapitalize", "none");
  await page.getByLabel("What do you want to know about this code?").fill("Why isn't it 6?");
  await page.getByRole("button", { name: "Ask the AI" }).click();
  await expect(page.getByText("Reply 1 about")).toBeVisible();
  await page.getByRole("button", { name: "Ask something else" }).click();
  await page.getByLabel("What do you want to know about this code?").fill("And with 8?");
  await page.getByRole("button", { name: "Ask the AI" }).click();
  await expect(page.getByText("Reply 2 about")).toBeVisible();
  await noSidewaysScroll(page);
  await page.reload();
  await expect(page.getByText("Reply 1 about")).toBeVisible();
  expect(sent.map((s) => s.path)).toEqual(["/ask", "/ask"]);
  expect(sent[1]!.body).toMatchObject({ verdict: "missed", answer: "6", thinking: "", ask: "And with 8?", earlier: [{ ask: "Why isn't it 6?", reply: "Reply 1 about `else`." }] });
});

test("a question that can't be sent is kept, and nothing new shows while AI feedback is off", async ({ page }) => {
  await page.route("https://feedback.test/**", (route) => route.abort());
  await page.goto(chain);
  await expect(page.getByRole("button", { name: "Explain your thinking" })).toHaveCount(0);
  await page.getByRole("textbox").fill("1");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByRole("heading", { name: "Takeaway" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask about this" })).toHaveCount(0);
  const review = page.url();
  await turnOnAi(page);
  await page.goto(review);
  await page.getByRole("button", { name: "Ask about this" }).click();
  await page.getByLabel("What do you want to know about this code?").fill("Why?");
  await page.getByRole("button", { name: "Ask the AI" }).click();
  await expect(page.getByText("You may be offline.")).toBeVisible();
  await expect(page.getByLabel("What do you want to know about this code?")).toHaveValue("Why?");
});

test("the code box handles Tab and Enter, and the keyboard can still leave it", async ({ page }) => {
  await page.goto("/#/do/zero-negatives.contents/deeper");
  const box = page.getByRole("textbox");
  const { height } = (await box.boundingBox())!;
  expect(height).toBeGreaterThan(180);
  await box.focus();
  await page.keyboard.type("for (int i = 0;;)");
  await page.keyboard.press("Enter");
  await page.keyboard.type("{");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("a();");
  await page.keyboard.press("Enter");
  await page.keyboard.type("b();");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("}");
  await expect(box).toHaveValue("for (int i = 0;;)\n{\n    a();\n    b();\n}");
  await page.getByRole("button", { name: "Indent", exact: true }).click();
  await expect(box).toHaveValue(/ {4}$/);
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(box).not.toBeFocused();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.locator(".mine")).toHaveText(/ {4}a\(\);/);
});

const inked = (page: Page) => page.locator("canvas").evaluate((c) => {
  const el = c as HTMLCanvasElement;
  return el.getContext("2d")!.getImageData(0, 0, el.width, el.height).data.some((v, i) => i % 4 === 3 && v > 0);
});
/** Playwright has no pencil, so this sends the events that one would cause. */
const pencil = (page: Page, pointerType: string) => page.locator("canvas").evaluate((el, type) => {
  const box = el.getBoundingClientRect();
  (el as HTMLElement).setPointerCapture = () => {};
  const send = (name: string, x: number) => el.dispatchEvent(new PointerEvent(name, {
    pointerType: type, pointerId: 7, pressure: 0.6, bubbles: true, cancelable: true, clientX: box.left + x, clientY: box.top + 60,
  }));
  send("pointerdown", 40);
  for (let x = 45; x < 160; x += 5) send("pointermove", x);
  send("pointerup", 160);
}, pointerType);

test("scratch pad notes follow the question to its feedback, and are then cleared", async ({ page }) => {
  await page.goto(chain);
  await page.getByRole("button", { name: "Scratch pad" }).click();
  await noSidewaysScroll(page);
  await pencil(page, "touch");
  expect(await inked(page)).toBe(false);
  await pencil(page, "pen");
  expect(await inked(page)).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await inked(page)).toBe(false);
  await page.getByRole("button", { name: "Draw with finger" }).click();
  await pencil(page, "touch");
  expect(await inked(page)).toBe(true);
  await page.getByRole("button", { name: "Clear" }).click();
  expect(await inked(page)).toBe(false);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await inked(page)).toBe(true);
  await page.getByRole("button", { name: "Eraser" }).click();
  await pencil(page, "pen");
  expect(await inked(page)).toBe(false);
  await page.getByRole("button", { name: "Undo" }).click();
  // With the eraser chosen, the pencil switches back to writing. Pressed again, it hides the pad and keeps the notes.
  await page.getByRole("button", { name: "Pen", exact: true }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Hide scratch pad" }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Eraser" })).toHaveCount(0);
  await page.getByRole("button", { name: "Scratch pad" }).click();
  expect(await inked(page)).toBe(true);
  await page.reload();
  expect(await inked(page)).toBe(true);
  await page.getByRole("textbox").fill("1");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByRole("heading", { name: "Takeaway" })).toBeVisible();
  expect(await inked(page)).toBe(true);
  const review = page.url();
  await page.reload();
  expect(await inked(page)).toBe(true);
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.goto(review);
  await expect(page.getByRole("heading", { name: "Takeaway" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
});

test("the scratch pad is under the answer in landscape and under the code in portrait, and turning the device keeps it", async ({ page, isMobile }) => {
  const [landscape, portrait] = isMobile ? [[932, 430], [430, 932]] : [[1194, 834], [834, 1194]];
  const turn = ([width, height]: number[]) => page.setViewportSize({ width: width!, height: height! });
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  await turn(portrait!);
  await page.goto(chain);
  await page.getByRole("button", { name: "Scratch pad" }).click();
  await pencil(page, "pen");
  await page.getByRole("button", { name: "Eraser" }).click();
  const underCode = async () => {
    const [code, pad, answers] = [await box(".snippet"), await box(".scratch"), await box(".answers")];
    expect(pad.y).toBeGreaterThanOrEqual(code.y + code.height);
    expect(answers.y).toBeGreaterThanOrEqual(pad.y + pad.height);
  };
  await underCode();
  await turn(landscape!);
  const [code, pad, answers] = [await box(".snippet"), await box(".scratch"), await box(".answers")];
  expect(pad.x).toBeGreaterThanOrEqual(code.x + code.width);
  expect(pad.x).toBe(answers.x);
  expect(pad.y).toBeGreaterThanOrEqual(answers.y + answers.height);
  expect(pad.y - answers.y - answers.height).toBeLessThan(30);
  await noSidewaysScroll(page);
  expect(await inked(page)).toBe(true);
  await expect(page.getByRole("button", { name: "Eraser" })).toHaveAttribute("aria-pressed", "true");
  await turn(portrait!);
  await underCode();
  expect(await inked(page)).toBe(true);
});

test("the home screen fits without scrolling, and Stats counts each question once", async ({ page, isMobile }) => {
  const [first, second] = snippets;
  for (const [snippet, right] of [[first, false], [first, true], [second, true]] as const) {
    await page.goto(`/#/do/${snippet.id}.${snippet.questions[0].id}/main`);
    await answer(page, snippet.questions[0], right);
  }
  await page.goto("/#/");
  const sizes = isMobile ? [[430, 932], [932, 430], [430, 740], [390, 664]] : [[1194, 834], [834, 1194], [1512, 860]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width: width!, height: height! });
    await noSidewaysScroll(page);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  }
  await expect(page.getByRole("heading", { level: 1, name: "Code Reading Gym" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Stats" })).toContainText("2 of 2 correct");
  await page.getByRole("link", { name: "Stats" }).click();
  await expect(page.locator(".score")).toHaveText("2 of 2 correct so far");
  await noSidewaysScroll(page);
  await expect(page.getByRole("link", { name: /Past answers/ })).toContainText("3");
});

test("Back goes up one level, and is missing where it would only repeat Home", async ({ page }) => {
  const header = page.locator("main > header");
  const up = (name: string) => header.getByRole("link", { name: `Back to ${name}`, exact: true });
  const title = (name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  for (const [path, name] of [["practice", "Practice"], ["follow-ups", "Follow-ups"], ["stats", "Stats"], ["ai", "Sync and AI feedback"], ["round/2/1", "0 of 8 correct"]]) {
    await page.goto(`/#/${path}`);
    await title(name!);
    await expect(header.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    await expect(header.getByRole("link", { name: /^Back/ })).toHaveCount(0);
  }
  const [first, second] = snippets;
  await page.goto("/#/practice");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(up("Practice")).toBeVisible();
  await answer(page, first.questions[0], true);
  await page.getByRole("button", { name: "Next question" }).click();
  await title(second.title);
  await up("Practice").click();
  await title("Practice");

  // An old answer goes back to the list that it was opened from, also after a reload.
  await page.goto("/#/stats");
  await page.getByRole("link", { name: "Past answers" }).click();
  await page.getByRole("link", { name: first.title }).click();
  await page.reload();
  await title(first.title);
  await up("Past answers").click();
  await title("Past answers");
  await up("Stats").click();
  await title("Stats");
  await page.goto("/#/round/2/1");
  await page.locator(".round a").first().click();
  await up("results").click();
  await title("1 of 8 correct");
  await page.goto("/#/flags");
  await up("Stats").click();
  await title("Stats");
});

test("Back from a follow-up or a review goes to Follow-ups", async ({ page }) => {
  const id = snippets[0].id;
  const back = page.locator("main > header").getByRole("link", { name: /^Back/ });
  await page.goto(`/#/do/${id}.follow-up/main`);
  await expect(back).toHaveAccessibleName("Back to Follow-ups");
  await answer(page, snippets[0].followUp.question, false);
  await expect(back).toHaveAccessibleName("Back to Follow-ups");
  await back.click();
  await expect(page.getByRole("heading", { level: 1, name: "Follow-ups" })).toBeVisible();

  const other = snippets[1];
  const question = other.questions[0];
  await page.goto(`/#/do/${other.id}.${question.id}/main`);
  await expect(back).toHaveAccessibleName("Back to Practice");
  await answer(page, question, true);
  await page.goto(`/#/do/${other.id}.${question.id}/main/review`);
  await expect(back).toHaveAccessibleName("Back to Follow-ups");
  await answer(page, question, true);
  await expect(back).toHaveAccessibleName("Back to Follow-ups");
});
