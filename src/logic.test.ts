import { describe, expect, test } from "vitest";
import { chatText } from "./chat";
import { EXERCISES, type Exercise, type PartName, partOf, type Question, TYPE_ORDER } from "./content";
import { type Answer, caseIsRight, emptyAnswer, isIncomplete, mark, sameValue } from "./marking";
import { type Attempt, currentRound, emptyProgress, finishedRound, isRated, mistakes, overall, type Progress, submit, unfinished } from "./progress";

const perfect = (q: Question): Answer => {
  const key = q.answer;
  switch (key.kind) {
    case "explain": return { kind: "explain", text: key.model };
    case "output": return { kind: "output", text: key.expected };
    case "cases": return { kind: "cases", rows: key.rows.map((r) => ({ text: r.expected ?? "", error: r.throws !== undefined })) };
    case "trace": return { kind: "trace", rows: key.rows };
  }
};
const parts = EXERCISES.flatMap((e) => (["main", "followUp"] as PartName[]).map((name) => ({ e, name, part: partOf(e, name) })));

function attempt(e: Exercise, part: PartName, day: number, good: boolean): Attempt {
  const answers = Object.fromEntries(partOf(e, part).questions.map((q) => [q.id, good ? perfect(q) : emptyAnswer(q.answer)]));
  const at = new Date(2027, 0, day, 21, 30);
  const result = submit(e, part, answers, at, `${e.id}-${part}-${day}`);
  for (const q of partOf(e, part).questions) result.ratings[q.id] ??= { verdict: good ? "correct" : "missed", by: "self", at: at.toISOString() };
  return result;
}
const withAttempts = (...attempts: Attempt[]): Progress => ({ ...emptyProgress(), attempts });
const [first, second] = EXERCISES as [Exercise, Exercise];

describe("the built-in exercises", () => {
  test("cover each type once at level 2", () => {
    expect(EXERCISES.filter((e) => e.level === 2).map((e) => e.type).sort()).toEqual([...TYPE_ORDER].sort());
  });
  test.each(parts)("$e.id $name marks its own answer key as correct and an empty form as wrong", ({ part }) => {
    for (const q of part.questions) {
      expect(isIncomplete(emptyAnswer(q.answer))).toBe(true);
      if (q.answer.kind === "explain") expect(mark(q.answer, perfect(q))).toEqual({});
      else {
        expect(mark(q.answer, perfect(q)).verdict).toBe("correct");
        expect(mark(q.answer, emptyAnswer(q.answer)).verdict).toBe("missed");
      }
    }
  });
  test.each(parts)("$e.id $name explains every wrong answer it lists", ({ part }) => {
    for (const { answer } of part.questions) {
      if (answer.kind === "output") for (const w of answer.commonWrong) expect(mark(answer, { kind: "output", text: w.text })).toEqual({ verdict: "missed", note: w.why });
      if (answer.kind === "trace") for (const w of answer.commonWrong) expect(mark(answer, { kind: "trace", rows: w.rows })).toEqual({ verdict: "partly", note: w.why });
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
    const row = { input: "f()", throws: "ArithmeticException", why: "" };
    expect(caseIsRight(row, { text: "", error: true })).toBe(true);
    expect(caseIsRight(row, { text: "error", error: false })).toBe(true);
    expect(caseIsRight(row, { text: "0", error: false })).toBe(false);
    expect(caseIsRight({ input: "f()", expected: "0", why: "" }, { text: "0", error: true })).toBe(false);
  });
  test("output needs exact spacing, but close answers are partly right", () => {
    const key = { kind: "output" as const, expected: "4 4", commonWrong: [] };
    expect(mark(key, { kind: "output", text: "4 4\n" }).verdict).toBe("correct");
    expect(mark(key, { kind: "output", text: "44" }).verdict).toBe("partly");
  });
});

describe("progress", () => {
  test("a miss comes back the next day and leaves when the follow-up is right", () => {
    const missed = attempt(first, "main", 4, false);
    expect(mistakes(withAttempts(missed), EXERCISES)).toEqual([{ exercise: first, dueOn: new Date(2027, 0, 5) }]);
    const again = attempt(first, "followUp", 5, false);
    expect(mistakes(withAttempts(missed, again), EXERCISES)[0]!.dueOn).toEqual(new Date(2027, 0, 6));
    expect(mistakes(withAttempts(missed, again, attempt(first, "followUp", 6, true)), EXERCISES)).toEqual([]);
  });
  test("repeating the original correctly does not clear a mistake", () => {
    expect(mistakes(withAttempts(attempt(first, "main", 4, false), attempt(first, "main", 5, true)), EXERCISES)).toHaveLength(1);
  });
  test("an attempt waits until its written answers are rated", () => {
    const answers = Object.fromEntries(first.questions.map((q) => [q.id, perfect(q)]));
    const open = submit(first, "main", answers, new Date(), "x");
    expect(isRated(open, first)).toBe(false);
    expect(unfinished(withAttempts(open), EXERCISES)).toBe(open);
    expect(mistakes(withAttempts(open), EXERCISES)).toEqual([]);
    expect(open.answers).toEqual(answers);
  });
  test("one weak answer makes the whole exercise partly correct", () => {
    const a = attempt(first, "main", 4, true);
    a.ratings[first.questions[0]!.id]!.verdict = "missed";
    expect(overall(a)).toBe("partly");
  });
  test("practice goes through the types in order, then reports the finished round", () => {
    let progress = emptyProgress();
    const seen: string[] = [];
    for (let e = currentRound(progress, EXERCISES, 2)?.next; e; e = currentRound(progress, EXERCISES, 2)?.next) {
      expect(finishedRound(progress, EXERCISES, e)).toBeUndefined();
      seen.push(e.type);
      progress = withAttempts(...progress.attempts, attempt(e, "main", 4, true));
    }
    expect(seen).toEqual(TYPE_ORDER);
    expect(finishedRound(progress, EXERCISES, second)?.exercises).toHaveLength(8);
  });
});

test("the chat text holds the code, my answer, the key and who rated it", () => {
  const text = chatText(second, attempt(second, "main", 4, true));
  for (const piece of [second.code[2]!, second.questions[1]!.prompt, "i | high | changes", "(marked by the app)", "(my own rating)"]) expect(text).toContain(piece);
});
