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

/** How long after the last answer about a snippet its review comes up, and how many reviews one day offers. */
export const REVIEW_AFTER_DAYS = 7;
export const REVIEWS_PER_DAY = 3;

export interface Mistake { snippet: string; followUp: Item; dueOn: Date }

const daysAfter = (at: string | Date, days: number) => {
  const day = new Date(at);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
};

export const isFollowUp = (item: Item) => item.kind === "followUp" || item.part === "followUp";

interface Standing {
  /** When a question about the snippet was last answered. */
  lastAt: string;
  /** False until an answer about the snippet has been rated. */
  known: boolean;
  /** When it was last missed, unless its follow-up has been answered correctly since. */
  missedAt?: string;
}

/**
 * Goes through the answers in order to see where each snippet stands. A follow-up question answered while its snippet
 * had no open mistake was a review. "Go deeper" questions are extra, so they don't count.
 */
function standings(progress: Progress) {
  const snippets = new Map<string, Standing>();
  const reviews: Attempt[] = [];
  for (const attempt of progress.attempts) {
    const item = itemOf(attempt);
    if (!item || item.kind === "deeper") continue;
    const before = snippets.get(item.snippet);
    if (isFollowUp(item) && before?.known && !before.missedAt) reviews.push(attempt);
    const now: Standing = { known: false, ...before, lastAt: attempt.submittedAt };
    if (isRated(attempt, item)) {
      now.known = true;
      if (overall(attempt) !== "correct") now.missedAt = attempt.submittedAt;
      else if (isFollowUp(item)) delete now.missedAt;
    }
    snippets.set(item.snippet, now);
  }
  return { snippets, reviews };
}

/**
 * A snippet joins the list when a question about it wasn't fully correct, and leaves it when its follow-up is.
 * The follow-up is due from the day after the latest miss.
 */
export function mistakes(progress: Progress): Mistake[] {
  return [...standings(progress).snippets]
    .flatMap(([snippet, { missedAt }]) => (missedAt ? [{ snippet, followUp: followUpOf(snippet), dueOn: daysAfter(missedAt, 1) }] : []))
    .sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
}

export interface Review { snippet: string; followUp: Item; dueOn: Date }

/**
 * Snippets without an open mistake come back for review with their follow-up question, the longest unseen first.
 * `ready` is empty while a follow-up is due. `nextOn` is the day of the next review when none is ready.
 */
export function reviews(progress: Progress, now: Date): { ready: Review[]; nextOn?: Date } {
  const { snippets, reviews: done } = standings(progress);
  const today = daysAfter(now, 0);
  const waiting = [...snippets]
    .filter(([, s]) => s.known && !s.missedAt)
    .sort(([, a], [, b]) => new Date(a.lastAt).getTime() - new Date(b.lastAt).getTime())
    .map(([snippet, { lastAt }]) => ({ snippet, followUp: followUpOf(snippet), dueOn: daysAfter(lastAt, REVIEW_AFTER_DAYS) }));
  const left = REVIEWS_PER_DAY - done.filter((a) => daysAfter(a.submittedAt, 0).getTime() === today.getTime()).length;
  const blocked = left <= 0 || mistakes(progress).some((m) => m.dueOn <= now);
  const ready = blocked ? [] : waiting.filter((r) => r.dueOn <= now).slice(0, left);
  if (ready.length > 0 || !waiting[0]) return { ready };
  const { dueOn } = waiting[0];
  return { ready, nextOn: dueOn <= now ? daysAfter(now, 1) : dueOn };
}

/** The ids of the answers that were given as reviews. */
export const reviewIds = (progress: Progress) => new Set(standings(progress).reviews.map((a) => a.id));

/** True when answering this item now would be a review. */
export function wouldBeReview(progress: Progress, item: Item): boolean {
  const standing = standings(progress).snippets.get(item.snippet);
  return isFollowUp(item) && standing !== undefined && standing.known && !standing.missedAt;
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
