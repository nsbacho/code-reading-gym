import { findItem, type Item, type Question, TYPES } from "./content";
import { shortId } from "./flags";
import type { Answer } from "./marking";
import type { Attempt, Flag } from "./progress";

const VERDICTS = { correct: "Correct", partly: "Partly correct", missed: "Missed" };
const RATERS = { app: "marked by the app", self: "my own rating", ai: "marked by AI" };

export const fullCode = (item: Item) => item.code.join("\n") + (item.usage ? `\n\n${item.usage.join("\n")}` : "");

export function describeAnswer(question: Question, answer: Answer | undefined): string {
  if (!answer) return "(no answer)";
  const key = question.answer;
  if (answer.kind === "cases" && key.kind === "cases") {
    return key.rows.map((row, i) => `- ${row.input}: ${answer.rows[i]?.error ? "causes an error" : answer.rows[i]?.text.trim() || "(no answer)"}`).join("\n");
  }
  if (answer.kind === "trace" && key.kind === "trace") {
    return [key.columns.join(" | "), ...answer.rows.map((r) => r.join(" | "))].join("\n");
  }
  if (answer.kind === "value" && answer.error) return "It causes an error.";
  return ("text" in answer && answer.text.trim()) || "(no answer)";
}

export function describeKey(question: Question): string {
  const key = question.answer;
  switch (key.kind) {
    case "explain": return key.model;
    case "output": return key.expected;
    case "value": return key.throws ?? key.expected!;
    case "cases": return key.rows.map((r) => `- ${r.input}: ${r.throws ?? r.expected}`).join("\n");
    case "trace": return [key.columns.join(" | "), ...key.rows.map((r) => r.join(" | "))].join("\n");
  }
}

/** Everything a tutor needs to discuss one attempt, as text to paste into a chat. */
export function chatText(item: Item, attempt: Attempt): string {
  const questions = item.questions.map((q, i) => {
    const rating = attempt.ratings[q.id];
    return [
      item.questions.length > 1 ? `### Question ${i + 1}` : "### Question", q.input && !q.prompt.includes(`\`${q.input}\``) ? `${q.prompt} \`${q.input}\`` : q.prompt,
      "**My answer:**", describeAnswer(q, attempt.answers[q.id]),
      ...(attempt.thinking?.[q.id] ? ["**My thinking:**", attempt.thinking[q.id]!] : []),
      "**Answer key:**", describeKey(q),
      ...(rating ? [`**Result:** ${VERDICTS[rating.verdict]} (${RATERS[rating.by]})`] : []),
    ].join("\n\n");
  });
  return [
    "Act as my Java code-reading coach. I just answered the question below. Evaluate my reasoning, not only my final answer. "
      + "Point out any misconception I may not have noticed, with a counterexample if you can. Then ask me whether I want to discuss anything.",
    `## ${TYPES[item.type]}, level ${item.level}: ${item.title}`,
    ...(item.intro ? [item.intro] : []),
    `\`\`\`java\n${fullCode(item)}\n\`\`\``,
    ...questions,
  ].join("\n\n");
}

export const flagsText = (flags: Flag[]) => [
  "Problems I flagged in Code Reading Gym:",
  ...flags.map((f) => `- ${findItem(f.exerciseId, f.part)?.title ?? f.exerciseId} (${f.exerciseId}${f.part === "main" ? "" : `, ${f.part}`}, #${shortId(f)}): ${f.note || "no note"}`),
].join("\n");
