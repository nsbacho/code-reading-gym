import { describe, expect, test } from "vitest";
import { type Edit, indent, newLine, outdent } from "./indent";
import { feedbackPad, forgetFeedbackNotes, hasInk, moveNotes, questionPad, readNotes, type Stroke, visible, writeNotes } from "./scratch";

/** Applies an edit to text in which | marks the selection. */
function edited(change: (value: string, start: number, end: number) => Edit, marked: string) {
  const start = marked.indexOf("|");
  const value = marked.replaceAll("|", "");
  const last = marked.lastIndexOf("|");
  const e = change(value, start, last === start ? start : last - 1);
  const result = value.slice(0, e.from) + e.text + value.slice(e.to);
  return e.start === e.end ? `${result.slice(0, e.start)}|${result.slice(e.start)}`
    : `${result.slice(0, e.start)}|${result.slice(e.start, e.end)}|${result.slice(e.end)}`;
}

describe("the code box", () => {
  test.each([
    ["Tab adds four spaces at the cursor", indent, "a|b", "a    |b"],
    ["Tab indents every selected line", indent, "x\na|b\nc|d", "x\n    a|b\n    c|d"],
    ["Shift and Tab moves a line back", outdent, "x\n      a|b", "x\n  a|b"],
    ["Shift and Tab never eats code", outdent, "  a|b\n    c", "a|b\n    c"],
    ["Shift and Tab works from inside the indent", outdent, "x\n  |      a", "x\n|    a"],
    ["Shift and Tab moves every selected line back", outdent, "    a|b\n        c|d", "a|b\n    c|d"],
    ["Enter keeps the indent", newLine, "    if|", "    if\n    |"],
    ["Enter splits a line", newLine, "  a|b", "  a\n  |b"],
    ["Enter replaces a selection", newLine, "a|bc|d", "a\n|d"],
  ])("%s", (_name, change, before, after) => expect(edited(change, before)).toBe(after));
});

describe("scratch pad notes", () => {
  const line: Stroke = { tool: "pen", points: [1, 2, 50, 3, 4, 50] };
  test("move from the question to its feedback, and are then thrown away", () => {
    writeNotes(questionPad("a/main"), [line]);
    writeNotes(questionPad("b/main"), [line]);
    moveNotes(questionPad("a/main"), feedbackPad("1"));
    expect(readNotes(questionPad("a/main"))).toEqual([]);
    expect(readNotes(feedbackPad("1"))).toEqual([line]);
    forgetFeedbackNotes(feedbackPad("1"));
    expect(readNotes(feedbackPad("1"))).toEqual([line]);
    forgetFeedbackNotes();
    expect(readNotes(feedbackPad("1"))).toEqual([]);
    expect(readNotes(questionPad("b/main"))).toEqual([line]);
  });
  test("a cleared pad is empty until the clearing is undone", () => {
    expect(visible([line, { tool: "clear" }, line])).toEqual([line]);
    expect(hasInk([line, { tool: "clear" }])).toBe(false);
    expect(hasInk([{ tool: "eraser", points: [1, 1, 50] }])).toBe(false);
  });
});
