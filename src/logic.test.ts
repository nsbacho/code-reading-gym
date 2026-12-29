import { describe, expect, test } from "vitest";
import { chatText } from "./chat";
import { findItem, followUpOf, type Item, ITEMS, lookOf, type Question, rounds, SNIPPETS } from "./content";
import { type Answer, CAPITAL_NOTE, caseIsRight, emptyAnswer, isIncomplete, mark, sameValue } from "./marking";
import { answeredSoFar, type Attempt, currentRound, emptyProgress, finishedRound, isRated, latest, mistakes, overall, type Progress, results, reviewIds, reviews, roundAnswer, submit, unfinished } from "./progress";

const perfect = (q: Question): Answer => {
  const key = q.answer;
  switch (key.kind) {
    case "explain": return { kind: "explain", text: key.model };
    case "output": return { kind: "output", text: key.expected };
    case "value": return { kind: "value", text: key.expected ?? "", error: key.throws !== undefined };
    case "cases": return { kind: "cases", rows: key.rows.map((r) => ({ text: r.expected ?? "", error: r.throws !== undefined })) };
    case "trace": return { kind: "trace", rows: key.rows };
  }
};

function attempt(item: Item, day: number, good: boolean): Attempt {
  const answers = Object.fromEntries(item.questions.map((q) => [q.id, good ? perfect(q) : emptyAnswer(q.answer)]));
  const at = new Date(2027, 0, day, 21, 30);
  const result = submit(item, answers, at, `${item.id}-${item.part}-${day}`);
  for (const q of item.questions) result.ratings[q.id] ??= { verdict: good ? "correct" : "missed", by: "self", at: at.toISOString() };
  return result;
}
const withAttempts = (...attempts: Attempt[]): Progress => ({ ...emptyProgress(), attempts });
const first = rounds(2)[0]![0]!;
const followUp = followUpOf(first.snippet);

describe("the built-in questions", () => {
  test("come from every file in content/java", () => {
    const files = Object.values(import.meta.glob<{ snippets: { id: string }[] }>("../content/java/*.json", { eager: true, import: "default" }));
    expect(files.flatMap((file) => file.snippets.map((s) => s.id)).sort()).toEqual(SNIPPETS.map((s) => s.id).sort());
  });
  test.each(ITEMS)("$id $part marks its own answer key as correct and an empty form as wrong", (item) => {
    for (const q of item.questions) {
      expect(isIncomplete(emptyAnswer(q.answer))).toBe(true);
      if (q.answer.kind === "explain") expect(mark(q.answer, perfect(q))).toEqual({});
      else {
        expect(mark(q.answer, perfect(q)).verdict).toBe("correct");
        expect(mark(q.answer, emptyAnswer(q.answer)).verdict).toBe("missed");
      }
    }
  });
  test.each(ITEMS)("$id $part explains every wrong answer it lists", (item) => {
    for (const { answer } of item.questions) {
      if (answer.kind === "output") for (const w of answer.commonWrong) expect(mark(answer, { kind: "output", text: w.text })).toEqual({ verdict: "missed", note: w.why });
      if (answer.kind === "value") for (const w of answer.commonWrong) expect(mark(answer, { kind: "value", text: w.text ?? "", error: w.error ?? false })).toEqual({ verdict: "missed", note: w.why });
      if (answer.kind === "trace") for (const w of answer.commonWrong) expect(mark(answer, { kind: "trace", rows: w.rows })).toEqual({ verdict: "partly", note: w.why });
    }
  });
  test("ask one thing at a time, except in the archive", () => {
    for (const item of ITEMS) if (item.kind !== "archived") expect(item.questions).toHaveLength(1);
  });
  test("change the code only where a question says so", () => {
    for (const s of SNIPPETS) for (const q of s.questions) {
      const item = findItem(`${s.id}.${q.id}`, "main")!;
      expect([...item.code, ...(item.usage ?? [])].join("\n") !== [...s.code, ...(s.usage ?? [])].join("\n")).toBe(q.change !== undefined);
      expect(findItem(item.id, "deeper")!.code).toEqual(item.code);
    }
  });
});

describe("comparing values", () => {
  test.each([
    ["6", "6.0"], [" TRUE ", "true"], ["[[1,-2],[-3,4]]", "{{1, -2}, {-3, 4}}"], ["star", "star"], ["“ell”", '"ell"'], ["ell", '"ell"'],
    ["–3", "-3"], ["“”", '""'], ["empty string", '""'],
  ])("%s matches %s", (entered, expected) => expect(sameValue(entered, expected)).toBe(true));
  test.each([["", '""'], ["5", "6"], ["Ell", '"ell"'], ["", "0"], ["{1, 2}", "{12}"], ["4", "4.5"]])(
    "%s does not match %s", (entered, expected) => expect(sameValue(entered, expected)).toBe(false));
  test("an expected error accepts the button or the word", () => {
    const row = { throws: "ArithmeticException" };
    expect(caseIsRight(row, { text: "", error: true })).toBe(true);
    expect(caseIsRight(row, { text: "error", error: false })).toBe(true);
    expect(caseIsRight(row, { text: "0", error: false })).toBe(false);
    expect(caseIsRight({ expected: "0" }, { text: "0", error: true })).toBe(false);
  });
  test("an added first capital counts as correct, with a note", () => {
    const right = { verdict: "correct", note: CAPITAL_NOTE };
    const value = { kind: "value" as const, expected: '"ell"', commonWrong: [{ text: "hell", why: "Too long." }] };
    const say = (text: string) => mark(value, { kind: "value", text, error: false });
    expect(say("Ell")).toEqual(right);
    expect(say("“Ell”")).toEqual(right);
    expect(say("ell")).toEqual({ verdict: "correct" });
    expect(say("ELL").verdict).toBe("missed");
    expect(say("eLl").verdict).toBe("missed");
    expect(say("Hell")).toEqual({ verdict: "missed", note: "Too long." });
    expect(mark({ ...value, expected: "true", commonWrong: [] }, { kind: "value", text: "True", error: false })).toEqual(right);
    expect(mark({ ...value, expected: "Ell", commonWrong: [] }, { kind: "value", text: "ell", error: false }).verdict).toBe("missed");
    expect(mark({ kind: "output", expected: "cat\ndog", commonWrong: [] }, { kind: "output", text: "Cat\ndog" })).toEqual(right);
    expect(mark({ kind: "trace", columns: ["i", "s"], rows: [["0", "a"], ["1", "ab"]], commonWrong: [] }, { kind: "trace", rows: [["0", "A"], ["1", "Ab"]] })).toEqual(right);
    expect(caseIsRight({ expected: "cat" }, { text: "Cat", error: false })).toBe(true);
  });
  test("a listed mistake about capitals is still a mistake", () => {
    const key = { kind: "value" as const, expected: "cat", commonWrong: [{ text: "Cat", why: "It stays lowercase." }] };
    expect(mark(key, { kind: "value", text: "Cat", error: false })).toEqual({ verdict: "missed", note: "It stays lowercase." });
  });
  test("output needs exact spacing, but close answers are partly right", () => {
    const key = { kind: "output" as const, expected: "4 4", commonWrong: [] };
    expect(mark(key, { kind: "output", text: "4 4\n" }).verdict).toBe("correct");
    expect(mark(key, { kind: "output", text: "44" }).verdict).toBe("partly");
  });
});

describe("progress", () => {
  test("a miss comes back the next day and leaves when the follow-up is right", () => {
    const missed = attempt(first, 4, false);
    expect(mistakes(withAttempts(missed))).toEqual([{ snippet: first.snippet, followUp, dueOn: new Date(2027, 0, 5) }]);
    const again = attempt(followUp, 5, false);
    expect(mistakes(withAttempts(missed, again))[0]!.dueOn).toEqual(new Date(2027, 0, 6));
    expect(mistakes(withAttempts(missed, again, attempt(followUp, 6, true)))).toEqual([]);
  });
  test("answering the original correctly does not clear a mistake", () => {
    expect(mistakes(withAttempts(attempt(first, 4, false), attempt(first, 5, true)))).toHaveLength(1);
  });
  test("a missed Go deeper question is not a mistake", () => {
    expect(mistakes(withAttempts(attempt(findItem(first.id, "deeper")!, 4, false)))).toEqual([]);
  });
  test("a written answer waits until it is rated", () => {
    const item = ITEMS.find((i) => i.kind === "question" && i.questions[0]!.answer.kind === "explain")!;
    const answers = Object.fromEntries(item.questions.map((q) => [q.id, perfect(q)]));
    const open = submit(item, answers, new Date(), "x");
    expect(isRated(open, item)).toBe(false);
    expect(unfinished(withAttempts(open))).toBe(open);
    expect(mistakes(withAttempts(open))).toEqual([]);
    expect(open.answers).toEqual(answers);
  });
  test("a round covers every snippet once, and the code comes back only after five other questions", () => {
    let progress = emptyProgress();
    const seen: Item[] = [];
    const finished: number[] = [];
    for (let item = currentRound(progress, 2)?.next; item; item = currentRound(progress, 2)?.next) {
      expect(finishedRound(progress, item)).toBeUndefined();
      seen.push(item);
      progress = withAttempts(...progress.attempts, attempt(item, 4, true));
      const number = finishedRound(progress, item);
      expect(number !== undefined).toBe(seen.length % 8 === 0);
      if (number) finished.push(number);
    }
    // The first round of every set comes before any code returns.
    expect(finished).toEqual([1, 4, 7, 10, 2, 3, 5, 6, 8, 9, 11, 12]);
    expect(seen).toHaveLength(96);
    seen.forEach((item, i) => {
      const before = seen.slice(0, i).findLastIndex((other) => other.snippet === item.snippet);
      if (before !== -1) expect(i - before).toBeGreaterThan(4);
    });
  });
});

describe("reviews", () => {
  const items = rounds(2)[0]!;
  const on = (day: number) => new Date(2027, 0, day, 8);
  const ready = (progress: Progress, day: number) => reviews(progress, on(day)).ready.map((r) => r.snippet);
  const right = (index: number, day: number) => attempt(items[index]!, day, true);
  const reviewed = (index: number, day: number, good = true) => attempt(followUpOf(items[index]!.snippet), day, good);
  const names = (...indexes: number[]) => indexes.map((i) => items[i]!.snippet);

  test("start seven days after the last answer about the snippet, with its follow-up question", () => {
    const progress = withAttempts(right(0, 4));
    const next = { snippet: first.snippet, item: followUp, dueOn: new Date(2027, 0, 11) };
    expect(reviews(progress, on(10))).toEqual({ ready: [], next, nextOn: new Date(2027, 0, 11) });
    expect(reviews(progress, on(11))).toEqual({ ready: [next], next });
    const laterQuestion = attempt(rounds(2)[1]!.find((i) => i.snippet === first.snippet)!, 9, true);
    expect(ready(withAttempts(right(0, 4), laterQuestion), 11)).toEqual([]);
    expect(reviews(emptyProgress(), on(4))).toEqual({ ready: [] });
  });
  test("come three a day, the longest unseen first", () => {
    const seen = [right(3, 1), right(0, 2), right(1, 2), right(2, 3), right(4, 4)];
    expect(ready(withAttempts(...seen), 20)).toEqual(names(3, 0, 1));
    expect(ready(withAttempts(...seen, reviewed(3, 20)), 20)).toEqual(names(0, 1));
    const three = withAttempts(...seen, reviewed(3, 20), reviewed(0, 20), reviewed(1, 20, false));
    expect(reviews(three, on(20))).toMatchObject({ ready: [], nextOn: new Date(2027, 0, 21) });
  });
  test("wait while a follow-up is due, and return once it is done", () => {
    const seen = [right(0, 1), attempt(items[1]!, 12, false)];
    expect(ready(withAttempts(...seen), 12)).toEqual(names(0));
    expect(ready(withAttempts(...seen), 13)).toEqual([]);
    expect(ready(withAttempts(...seen, reviewed(1, 13)), 13)).toEqual(names(0));
  });
  test("a missed review becomes a follow-up, and a correct one goes to the back of the line", () => {
    const missed = withAttempts(right(0, 1), right(1, 2), reviewed(0, 10, false));
    expect(mistakes(missed).map((m) => [m.snippet, m.dueOn])).toEqual([[first.snippet, new Date(2027, 0, 11)]]);
    expect(ready(withAttempts(right(0, 1), right(1, 2), reviewed(0, 10)), 20)).toEqual(names(1, 0));
  });
  test("can be brought up early, and start over once every answered question has been reviewed", () => {
    const deeper = (index: number) => findItem(items[index]!.id, "deeper")!;
    let progress = withAttempts(right(0, 1), right(1, 2), attempt(deeper(1), 2, true), attempt(items[2]!, 3, false));
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
      const { ready: none, next } = reviews(progress, on(4));
      expect(none).toEqual([]);
      seen.push(`${next!.item.id}/${next!.item.part}`);
      const at = new Date(2027, 0, 4, 9, i).toISOString();
      progress = withAttempts(...progress.attempts, { ...attempt(next!.item, 4, true), review: true, id: `review-${i}`, submittedAt: at });
    }
    const [a, b] = [items[0]!, items[1]!].map((i) => ({ main: `${i.id}/main`, deeper: `${i.id}/deeper`, followUp: `${i.snippet}.follow-up/main` }));
    const all = [a!.followUp, b!.followUp, a!.deeper, b!.main, a!.main, b!.deeper];
    expect(seen).toEqual([...all, a!.followUp, b!.followUp]);
    expect(reviewIds(progress).size).toBe(8);
  });
  test("include a new Go deeper question only once its main question is answered, and count a miss there", () => {
    const deeper = findItem(first.id, "deeper")!;
    const before = [right(0, 1), reviewed(0, 10)];
    expect(reviews(withAttempts(...before), on(11)).next!.item).toBe(deeper);
    const tried = attempt(deeper, 11, false);
    expect(mistakes(withAttempts(...before, { ...tried, review: true }))).toHaveLength(1);
    expect(mistakes(withAttempts(...before, tried))).toEqual([]);
    expect(reviews(withAttempts(...before, { ...attempt(deeper, 11, true), review: true }), on(12)).next!.item).toBe(first);
  });
  test("of any question count when missed, but don't change the stats or the round", () => {
    const deeper = findItem(first.id, "deeper")!;
    const before = withAttempts(right(0, 1), attempt(deeper, 1, false), reviewed(0, 10));
    expect(mistakes(before)).toEqual([]);
    expect(mistakes(withAttempts(...before.attempts, attempt(deeper, 20, false)))[0]!.dueOn).toEqual(new Date(2027, 0, 21));
    const missedAgain = withAttempts(...before.attempts, attempt(first, 20, false));
    expect(mistakes(missedAgain)).toHaveLength(1);
    expect(results(missedAgain)).toMatchObject({ right: 1, total: 1 });
    expect(roundAnswer(missedAgain, first)).toBe(before.attempts[0]);
  });
  test("are told apart from follow-ups", () => {
    const progress = withAttempts(right(0, 1), reviewed(0, 10, false), reviewed(0, 11), reviewed(0, 20));
    expect([...reviewIds(progress)]).toEqual([10, 20].map((d) => `${followUp.id}-main-${d}`));
  });
});

test("new snippets are added as later rounds, so the first three rounds never change", () => {
  const firstSet = ["account-update", "shared-pairs", "filtered-average", "zero-negatives", "trim-ends", "starts-with-a", "branch-order", "new-highs"];
  rounds(2).slice(0, 3).forEach((round, i) => {
    expect(round.map((item) => item.snippet)).toEqual([...firstSet.slice(i * 3), ...firstSet.slice(0, i * 3)]);
  });
});

test("a round that was started is finished before new code comes up", () => {
  const all = rounds(2);
  const done = [0, 1, 2, 3].flatMap((i) => all[i]!).map((item) => attempt(item, 4, true));
  expect(currentRound(withAttempts(...done), 2)!.number).toBe(7);
  const started = withAttempts(...done, attempt(all[4]![0]!, 5, true));
  expect(currentRound(started, 2)).toMatchObject({ number: 5, next: all[4]![1] });
  expect(currentRound(withAttempts(...started.attempts, ...all[4]!.slice(1).map((item) => attempt(item, 5, true))), 2)!.number).toBe(7);
});

test("a question is labeled by how often its code has come up, and the total counts each question once", () => {
  expect(rounds(2).slice(0, 4).map((round) => [...new Set(round.map(lookOf))])).toEqual([["New code"], ["Second look"], ["Third look"], ["New code"]]);
  const progress = withAttempts(attempt(first, 4, true), attempt(followUp, 5, true), attempt(first, 6, false));
  expect(answeredSoFar(progress, 2)).toEqual({ done: 1, total: SNIPPETS.flatMap((s) => s.questions).length });
});

describe("progress saved before the switch to one question at a time", () => {
  const old = findItem("branch-order", "main")!;
  test("is still found, and a miss leads to the new follow-up", () => {
    expect(old.questions).toHaveLength(3);
    const saved = attempt(old, 4, true);
    saved.ratings.order!.verdict = "missed";
    expect(overall(saved)).toBe("partly");
    const list = mistakes(withAttempts(saved));
    expect(list.map((m) => m.followUp.id)).toEqual(["branch-order.follow-up"]);
    expect(mistakes(withAttempts(saved, attempt(list[0]!.followUp, 5, true)))).toEqual([]);
  });
  test("does not count as answering the new questions", () => {
    const progress = withAttempts(attempt(old, 4, true));
    expect(currentRound(progress, 2)!.items.every((item) => !latest(progress, item))).toBe(true);
  });
  test("every archived exercise has a snippet to follow up", () => {
    for (const item of ITEMS) expect(followUpOf(item.snippet)).toBeDefined();
  });
});

test("the chat text holds the code, my answer, the key and who rated it", () => {
  const item = findItem("new-highs.table", "main")!;
  const text = chatText(item, attempt(item, 4, true));
  for (const piece of [item.code[2]!, item.questions[0]!.prompt, "i | high", "(marked by the app)"]) expect(text).toContain(piece);
});

test("thinking is kept with the answer only when there is some", () => {
  const item = findItem("branch-order.chain", "main")!;
  const answers = { chain: perfect(item.questions[0]!) };
  expect(submit(item, answers, new Date(), "x", { chain: " " }).thinking).toBeUndefined();
  const saved = submit(item, answers, new Date(), "x", { chain: "else skips it" });
  expect(saved.thinking).toEqual({ chain: "else skips it" });
  expect(saved.ratings.chain).toMatchObject({ verdict: "correct", by: "app" });
  expect(chatText(item, saved)).toContain("else skips it");
});
