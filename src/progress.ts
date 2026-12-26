import { type ExerciseType, findItem, followUpOf, type Item, type PartName, rounds, TYPES } from "./content";
import type { AiReply, Exchange } from "./feedback";
import { type Answer, mark, type Verdict } from "./marking";

/** Who decided a rating. The learner can overrule the AI. */
export type RatedBy = "app" | "self" | "ai";
export interface Rating { verdict: Verdict; by: RatedBy; at: string }

/** One submitted item. Answers are kept in full so that they can be reviewed again later. */
export interface Attempt {
  id: string;
  /** The id of the item. The name dates from when an item was a whole exercise. */
  exerciseId: string;
  part: PartName;
  submittedAt: string;
  answers: Record<string, Answer>;
  ratings: Record<string, Rating>;
  /** How the learner got an answer that the app marks, if they said. */
  thinking?: Record<string, string>;
  /** What the AI said about a written answer, or about the thinking behind another answer. */
  ai?: Record<string, AiReply>;
  /** Questions asked about the code after the feedback. */
  asked?: Record<string, Exchange[]>;
}

export interface Flag { id: string; exerciseId: string; part: PartName; note: string; at: string }

export interface Progress {
  version: 1;
  level: number | null;
  /** When the level was chosen. The newest choice counts on every device. */
  levelAt?: string;
  attempts: Attempt[];
  /** Answers typed but not submitted yet, by "item/part". */
  drafts: Record<string, Record<string, Answer>>;
  /** Thinking typed but not submitted yet, by "item/part". */
  thoughts?: Record<string, Record<string, string>>;
  flags: Flag[];
  /** The ids of flags that were removed, so that other devices remove them too. */
  removedFlags?: string[];
  /** What the server had at the last sync. Missing until this device has synced. */
  sync?: { person: string; rev: number; at: string; confirmed: Record<string, string> };
}

export const emptyProgress = (): Progress => ({ version: 1, level: null, attempts: [], drafts: {}, flags: [] });

export const draftKey = (item: Item) => `${item.id}/${item.part}`;
export const itemOf = (attempt: Attempt) => findItem(attempt.exerciseId, attempt.part);

export function submit(item: Item, answers: Record<string, Answer>, now: Date, id: string, thoughts: Record<string, string> = {}): Attempt {
  const at = now.toISOString();
  const ratings: Attempt["ratings"] = {};
  for (const q of item.questions) {
    const { verdict } = mark(q.answer, answers[q.id]!);
    if (verdict) ratings[q.id] = { verdict, by: "app", at };
  }
  const thinking = Object.fromEntries(Object.entries(thoughts).filter(([, text]) => text.trim() !== ""));
  return { id, exerciseId: item.id, part: item.part, submittedAt: at, answers, ratings, ...(Object.keys(thinking).length > 0 && { thinking }) };
}

export const isRated = (attempt: Attempt, item: Item) => item.questions.every((q) => attempt.ratings[q.id]);

/** The weakest rating decides the result when an item has several questions. */
export function overall(attempt: Attempt): Verdict {
  const verdicts = Object.values(attempt.ratings).map((r) => r.verdict);
  if (verdicts.every((v) => v === "correct")) return "correct";
  return verdicts.every((v) => v === "missed") ? "missed" : "partly";
}

export interface Mistake { snippet: string; followUp: Item; dueOn: Date }

const nextDay = (iso: string) => {
  const day = new Date(iso);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
};

/**
 * A snippet joins the list when a question about it wasn't fully correct, and leaves it when its follow-up is.
 * The follow-up is due from the day after the latest miss. "Go deeper" questions are extra, so they don't count.
 */
export function mistakes(progress: Progress): Mistake[] {
  const found = new Map<string, Mistake>();
  for (const attempt of progress.attempts) {
    const item = itemOf(attempt);
    if (!item || item.kind === "deeper" || !isRated(attempt, item)) continue;
    if (overall(attempt) !== "correct") {
      found.set(item.snippet, { snippet: item.snippet, followUp: followUpOf(item.snippet), dueOn: nextDay(attempt.submittedAt) });
    } else if (item.kind === "followUp" || item.part === "followUp") found.delete(item.snippet);
  }
  return [...found.values()].sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
}

/** An attempt that was submitted but still has written answers to rate. */
export const unfinished = (progress: Progress) =>
  progress.attempts.findLast((a) => {
    const item = itemOf(a);
    return item !== undefined && !isRated(a, item);
  });

export const latest = (progress: Progress, item: Item) =>
  progress.attempts.findLast((a) => a.exerciseId === item.id && a.part === item.part);

export interface Round { number: number; items: Item[]; next: Item | undefined }

/** The round in progress, or the last one when every question at the level is done. */
export function currentRound(progress: Progress, level: number): Round | undefined {
  const all = rounds(level);
  const open = all.findIndex((round) => round.some((item) => !latest(progress, item)));
  const index = open === -1 ? all.length - 1 : open;
  const items = all[index];
  return items && { number: index + 1, items, next: items.find((item) => !latest(progress, item)) };
}

/** The number of the round this question belongs to, if every question in it has now been answered. */
export function finishedRound(progress: Progress, item: Item): number | undefined {
  const index = rounds(item.level).findIndex((round) => round.includes(item));
  const done = index !== -1 && rounds(item.level)[index]!.every((other) => latest(progress, other));
  return done ? index + 1 : undefined;
}

/** How many practice questions were fully correct, in all and by type. The latest answer to each question counts. */
export function results(progress: Progress) {
  const answers = new Map<string, { type: ExerciseType; correct: boolean }>();
  for (const attempt of progress.attempts) {
    const item = itemOf(attempt);
    if (item?.kind === "question" && isRated(attempt, item)) answers.set(item.id, { type: item.type, correct: overall(attempt) === "correct" });
  }
  const count = (list: { correct: boolean }[]) => ({ right: list.filter((a) => a.correct).length, total: list.length });
  const all = [...answers.values()];
  const types = (Object.keys(TYPES) as ExerciseType[]).map((type) => ({ type, ...count(all.filter((a) => a.type === type)) }));
  return { ...count(all), types: types.filter((t) => t.total > 0) };
}
