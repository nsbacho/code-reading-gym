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

const saysError = (text: string) => /^(an?\s+)?(error|exception|throws|\w*exception|runtime error)\b/i.test(text.trim());

export function caseIsRight(row: Pick<CaseRow, "expected" | "throws">, entered: { text: string; error: boolean } | undefined): boolean {
  if (!entered) return false;
  const error = entered.error || saysError(entered.text);
  return row.throws !== undefined ? error : !error && sameValue(entered.text, row.expected!);
}

const outputLines = (text: string) => plainKeys(text).replace(/\s+$/, "").split("\n").map((l) => l.trimEnd()).join("\n").trimStart();

export const sameOutput = (entered: string, expected: string) => outputLines(entered) === outputLines(expected);
const sameButForSpaces = (entered: string, expected: string) =>
  plainKeys(entered).replace(/\s/g, "") === expected.replace(/\s/g, "");

const filled = (rows: string[][]) => rows.filter((r) => r.some((c) => c.trim() !== ""));
const sameRow = (a: string[] | undefined, b: string[] | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && b.every((cell, i) => sameValue(a[i]!, cell));
const sameRows = (a: string[][], b: string[][]) => a.length === b.length && b.every((row, i) => sameRow(a[i], row));

export interface Marked {
  /** Missing for written answers, which the learner rates. */
  verdict?: Verdict;
  /** Feedback about the particular mistake, when it was one the exercise expected. */
  note?: string;
}

export function mark(key: AnswerKey, answer: Answer): Marked {
  if (key.kind === "explain") return {};
  if (key.kind === "cases" && answer.kind === "cases") {
    const right = key.rows.filter((row, i) => caseIsRight(row, answer.rows[i])).length;
    return { verdict: right === key.rows.length ? "correct" : right > 0 ? "partly" : "missed" };
  }
  if (key.kind === "value" && answer.kind === "value") {
    if (caseIsRight(key, answer)) return { verdict: "correct" };
    const error = answer.error || saysError(answer.text);
    const known = key.commonWrong.find((w) => (error ? w.error : w.text !== undefined && sameValue(answer.text, w.text)));
    return known ? { verdict: "missed", note: known.why } : { verdict: "missed" };
  }
  if (key.kind === "output" && answer.kind === "output") {
    if (sameOutput(answer.text, key.expected)) return { verdict: "correct" };
    const known = key.commonWrong.find((w) => sameOutput(answer.text, w.text));
    if (known) return { verdict: "missed", note: known.why };
    if (sameButForSpaces(answer.text, key.expected)) {
      return { verdict: "partly", note: "The characters are right, but the spaces or line breaks are not exact." };
    }
    return { verdict: "missed" };
  }
  if (key.kind === "trace" && answer.kind === "trace") {
    const rows = filled(answer.rows);
    if (sameRows(rows, key.rows)) return { verdict: "correct" };
    const known = key.commonWrong.find((w) => sameRows(rows, w.rows));
    if (known) return { verdict: "partly", note: known.why };
    const right = key.rows.filter((row, i) => sameRow(rows[i], row)).length;
    return { verdict: right * 2 >= key.rows.length ? "partly" : "missed" };
  }
  return { verdict: "missed" };
}

export const traceRowIsRight = (key: string[] | undefined, entered: string[] | undefined) => sameRow(entered, key);
export const filledRows = filled;
