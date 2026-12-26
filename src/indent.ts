// What Tab and Enter do in the box for writing code.
export const INDENT = "    ";

/** Replaces the text between `from` and `to` with `text`, then selects from `start` to `end`. */
export interface Edit { from: number; to: number; text: string; start: number; end: number }

const lineStart = (value: string, at: number) => value.lastIndexOf("\n", at - 1) + 1;

export function indent(value: string, start: number, end: number): Edit {
  if (start === end) return { from: start, to: end, text: INDENT, start: start + INDENT.length, end: start + INDENT.length };
  const from = lineStart(value, start);
  const lines = value.slice(from, end).split("\n");
  const text = lines.map((line) => INDENT + line).join("\n");
  return { from, to: end, text, start: start + INDENT.length, end: from + text.length };
}

export function outdent(value: string, start: number, end: number): Edit {
  const from = lineStart(value, start);
  const newline = value.indexOf("\n", end);
  const to = newline === -1 ? value.length : newline;
  const lines = value.slice(from, to).split("\n");
  const text = lines.map((line) => line.replace(/^ {1,4}/, "")).join("\n");
  const first = lines[0]!.length - lines[0]!.replace(/^ {1,4}/, "").length;
  const moved = Math.max(from, start - first);
  return { from, to, text, start: moved, end: start === end ? moved : Math.max(moved, end - (to - from - text.length)) };
}

/** A new line that starts as far in as the current one. */
export function newLine(value: string, start: number, end: number): Edit {
  const spaces = /^ */.exec(value.slice(lineStart(value, start), start))![0];
  const at = start + 1 + spaces.length;
  return { from: start, to: end, text: `\n${spaces}`, start: at, end: at };
}
