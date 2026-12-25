import { type Exercise, findExercise, type Part, partOf, type Question, TYPES } from "./content";
import type { Answer } from "./marking";
import type { Attempt, Flag } from "./progress";

const VERDICTS = { correct: "Correct", partly: "Partly correct", missed: "Missed" };
const RATERS = { app: "marked by the app", self: "my own rating", ai: "marked by AI" };

export const fullCode = (part: Part) => part.code.join("\n") + (part.usage ? `\n\n${part.usage.join("\n")}` : "");

function describeAnswer(question: Question, answer: Answer | undefined): string {
  if (!answer) return "(no answer)";
  const key = question.answer;
  if (answer.kind === "cases" && key.kind === "cases") {
    return key.rows.map((row, i) => `- ${row.input}: ${answer.rows[i]?.error ? "causes an error" : answer.rows[i]?.text.trim() || "(no answer)"}`).join("\n");
  }
  if (answer.kind === "trace" && key.kind === "trace") {
    return [key.columns.join(" | "), ...answer.rows.map((r) => r.join(" | "))].join("\n");
  }
  return ("text" in answer && answer.text.trim()) || "(no answer)";
}

function describeKey(question: Question): string {
  const key = question.answer;
  switch (key.kind) {
    case "explain": return key.model;
    case "output": return key.expected;
    case "cases": return key.rows.map((r) => `- ${r.input}: ${r.throws ?? r.expected}`).join("\n");
    case "trace": return [key.columns.join(" | "), ...key.rows.map((r) => r.join(" | "))].join("\n");
  }
}

/** Everything a tutor needs to discuss one attempt, as text to paste into a chat. */
export function chatText(exercise: Exercise, attempt: Attempt): string {
  const part = partOf(exercise, attempt.part);
  const questions = part.questions.map((q, i) => {
    const rating = attempt.ratings[q.id];
    return [
      `### Question ${i + 1}`, q.prompt,
      "**My answer:**", describeAnswer(q, attempt.answers[q.id]),
      "**Answer key:**", describeKey(q),
      ...(rating ? [`**Result:** ${VERDICTS[rating.verdict]} (${RATERS[rating.by]})`] : []),
    ].join("\n\n");
  });
  return [
    "Act as my Java code-reading coach. I just finished the exercise below. Evaluate my reasoning, not only my final answers. "
      + "Point out any misconception I may not have noticed, with a counterexample if you can. Then ask me whether I want to discuss anything.",
    `## ${TYPES[exercise.type]}, level ${exercise.level}: ${exercise.title}`,
    ...(part.intro ? [part.intro] : []),
    `\`\`\`java\n${fullCode(part)}\n\`\`\``,
    ...questions,
  ].join("\n\n");
}

export const flagsText = (flags: Flag[]) => [
  "Problems I flagged in Code Reading Gym:",
  ...flags.map((f) => `- ${findExercise(f.exerciseId)?.title ?? f.exerciseId} (${f.exerciseId}${f.part === "followUp" ? ", follow-up" : ""}): ${f.note || "no note"}`),
].join("\n");
