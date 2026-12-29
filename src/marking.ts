import type { AnswerKey, CaseRow } from "./content";

export type Verdict = "correct" | "partly" | "missed";

/** What the learner entered for one question. */
export type Answer =
  | { kind: "explain"; text: string }
  | { kind: "output"; text: string }
  | { kind: "value"; text: string; error: boolean }
  | { kind: "cases"; rows: { text: string; error: boolean }[] }
  | { kind: "trace"; rows: string[][] };

export function emptyAnswer(key: AnswerKey): Answer {
  switch (key.kind) {
    case "cases": return { kind: "cases", rows: key.rows.map(() => ({ text: "", error: false })) };
    case "trace": return { kind: "trace", rows: [key.columns.map(() => "")] };
    case "value": return { kind: "value", text: "", error: false };
    default: return { kind: key.kind, text: "" };
  }
}

/** True when nothing was entered, or when some inputs of a list were left out. */
export function isIncomplete(answer: Answer): boolean {
  switch (answer.kind) {
    case "cases": return answer.rows.some((r) => !r.error && r.text.trim() === "");
    case "trace": return answer.rows.every((r) => r.every((c) => c.trim() === ""));
    case "value": return !answer.error && answer.text.trim() === "";
    default: return answer.text.trim() === "";
  }
}

// iPhone and iPad keyboards swap in curly quotes and long dashes.
const plainKeys = (text: string) =>
  text.replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[−–—]/g, "-").replace(/\u00a0/g, " ");

/** Compares values the way a teacher would: spacing, quotes, bracket style and 6 or 6.0 don't matter. */
export function sameValue(entered: string, expected: string): boolean {
  const tidy = (text: string) => plainKeys(text).trim().replace(/\s+/g, "").replace(/\[/g, "{").replace(/\]/g, "}");
  const a = tidy(entered);
  const b = tidy(expected);
  if (a === "") return false;
  if (b === '""') return a === '""' || a === "''" || /^(the)?empty(string)?$/i.test(a);
  if (b === "true" || b === "false") return a.toLowerCase() === b;
  const number = /^-?\d+(\.\d+)?$/;
  if (number.test(a) && number.test(b)) return Number(a) === Number(b);
  const bare = (text: string) => text.replace(/["']/g, "");
  return bare(a) === bare(b);
}

const FIRST_LETTER = /^[\s"'“”„‘’{[]*([a-z])/i;

/** True when the answer starts with a capital where the key has the same letter in lowercase. iPad handwriting adds these. */
export function addsCapital(entered: string, expected: string): boolean {
  const mine = FIRST_LETTER.exec(entered)?.[1];
  const theirs = FIRST_LETTER.exec(expected)?.[1];
  return mine !== undefined && mine !== theirs && mine.toLowerCase() === theirs;
}

type Same = (entered: string, expected: string) => boolean;
const forgiving = (same: Same): Same => (entered, expected) =>
  same(entered, expected) || (addsCapital(entered, expected) && same(entered.replace(/[a-z]/i, (c) => c.toLowerCase()), expected));

export const CAPITAL_NOTE = "You have a capital first letter where the exact answer has a lowercase one. It still counts as correct, because iPad handwriting can add it, but Java treats the two as different.";
const correct = (capital: boolean): Marked => (capital ? { verdict: "correct", note: CAPITAL_NOTE } : { verdict: "correct" });

const saysError = (text: string) => /^(an?\s+)?(error|exception|throws|\w*exception|runtime error)\b/i.test(text.trim());

export function caseIsRight(row: Pick<CaseRow, "expected" | "throws">, entered: { text: string; error: boolean } | undefined, same = forgiving(sameValue)): boolean {
  if (!entered) return false;
  const error = entered.error || saysError(entered.text);
  return row.throws !== undefined ? error : !error && same(entered.text, row.expected!);
}

const outputLines = (text: string) => plainKeys(text).replace(/\s+$/, "").split("\n").map((l) => l.trimEnd()).join("\n").trimStart();

export const sameOutput = (entered: string, expected: string) => outputLines(entered) === outputLines(expected);
const sameButForSpaces = (entered: string, expected: string) =>
  plainKeys(entered).replace(/\s/g, "") === expected.replace(/\s/g, "");

const filled = (rows: string[][]) => rows.filter((r) => r.some((c) => c.trim() !== ""));
const sameRow = (a: string[] | undefined, b: string[] | undefined, same = forgiving(sameValue)) =>
  a !== undefined && b !== undefined && a.length === b.length && b.every((cell, i) => same(a[i]!, cell));
const sameRows = (a: string[][], b: string[][], same: Same) => a.length === b.length && b.every((row, i) => sameRow(a[i], row, same));

export interface Marked {
  /** Missing for written answers, which the learner rates. */
  verdict?: Verdict;
  /** Feedback about the particular mistake, when it was one the exercise expected. */
  note?: string;
}

/** Tries an exact match with the key and its known mistakes before forgiving an added capital, so that a mistake about capitals is still caught. */
export function mark(key: AnswerKey, answer: Answer): Marked {
  if (key.kind === "explain") return {};
  if (key.kind === "cases" && answer.kind === "cases") {
    const right = key.rows.filter((row, i) => caseIsRight(row, answer.rows[i])).length;
    return { verdict: right === key.rows.length ? "correct" : right > 0 ? "partly" : "missed" };
  }
  if (key.kind === "value" && answer.kind === "value") {
    const error = answer.error || saysError(answer.text);
    for (const same of [sameValue, forgiving(sameValue)]) {
      if (caseIsRight(key, answer, same)) return correct(!error && addsCapital(answer.text, key.expected!));
      const known = key.commonWrong.find((w) => (error ? w.error : w.text !== undefined && same(answer.text, w.text)));
      if (known) return { verdict: "missed", note: known.why };
    }
    return { verdict: "missed" };
  }
  if (key.kind === "output" && answer.kind === "output") {
    for (const same of [sameOutput, forgiving(sameOutput)]) {
      if (same(answer.text, key.expected)) return correct(addsCapital(answer.text, key.expected));
      const known = key.commonWrong.find((w) => same(answer.text, w.text));
      if (known) return { verdict: "missed", note: known.why };
    }
    if (forgiving(sameButForSpaces)(answer.text, key.expected)) {
      return { verdict: "partly", note: "The characters are right, but the spaces or line breaks are not exact." };
    }
    return { verdict: "missed" };
  }
  if (key.kind === "trace" && answer.kind === "trace") {
    const rows = filled(answer.rows);
    for (const same of [sameValue, forgiving(sameValue)]) {
      if (sameRows(rows, key.rows, same)) return correct(rows.some((row, i) => row.some((cell, j) => addsCapital(cell, key.rows[i]![j]!))));
      const known = key.commonWrong.find((w) => sameRows(rows, w.rows, same));
      if (known) return { verdict: "partly", note: known.why };
    }
    const right = key.rows.filter((row, i) => sameRow(rows[i], row)).length;
    return { verdict: right * 2 >= key.rows.length ? "partly" : "missed" };
  }
  return { verdict: "missed" };
}

export const traceRowIsRight = (key: string[] | undefined, entered: string[] | undefined) => sameRow(entered, key);
export const filledRows = filled;
