import { type ExerciseType, findItem, followUpOf, type Item, ITEMS, type PartName, rounds, TYPES } from "./content";
import type { AiReply, Exchange } from "./feedback";
import { type Answer, mark, type Verdict } from "./marking";
import { isAboutOldWording, isOut, type Opinion } from "./opinions";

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
  /** True when it was opened as a review. Without this, a first try at a "Go deeper" question looks the same either way. */
  review?: true;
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
  /** What the learner thinks of the questions, one per question. */
  opinions?: Opinion[];
  /** What the server had at the last sync. Missing until this device has synced. `format` is the SYNC_FORMAT it was synced in. */
  sync?: { person: string; rev: number; at: string; confirmed: Record<string, string>; format?: number };
}

export const emptyProgress = (): Progress => ({ version: 1, level: null, attempts: [], drafts: {}, flags: [] });

export const draftKey = (item: Item) => `${item.id}/${item.part}`;
export const itemOf = (attempt: Attempt) => findItem(attempt.exerciseId, attempt.part);

export function submit(item: Item, answers: Record<string, Answer>, now: Date, id: string, thoughts: Record<string, string> = {}, review = false): Attempt {
  const at = now.toISOString();
  const ratings: Attempt["ratings"] = {};
  for (const q of item.questions) {
    const { verdict } = mark(q.answer, answers[q.id]!);
    if (verdict) ratings[q.id] = { verdict, by: "app", at };
  }
  const thinking = Object.fromEntries(Object.entries(thoughts).filter(([, text]) => text.trim() !== ""));
  return { id, exerciseId: item.id, part: item.part, submittedAt: at, ...(review && { review: true as const }), answers, ratings, ...(Object.keys(thinking).length > 0 && { thinking }) };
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
  /** The items about the snippet that have been answered, by draftKey. */
  answered: Map<string, { lastAt: string; reviewed: boolean }>;
}

/** True when the answer was given before the question was reworded. The question then counts as new. */
const isStale = (attempt: Attempt) => isAboutOldWording(`${attempt.exerciseId}/${attempt.part}`, attempt.submittedAt);

/**
 * Answering an item is a review when its snippet has no open mistake, and the item is a follow-up, was answered before,
 * or was opened as a review.
 */
const countsAsReview = (standing: Standing | undefined, item: Item, asReview = false) =>
  standing !== undefined && standing.known && !standing.missedAt && (asReview || isFollowUp(item) || standing.answered.has(draftKey(item)));

/**
 * Goes through the answers in order to see where each snippet stands. "Go deeper" questions are extra, so they only
 * count as a miss when they come back as a review.
 */
function standings(progress: Progress) {
  const snippets = new Map<string, Standing>();
  const reviews: Attempt[] = [];
  for (const attempt of progress.attempts) {
    const item = itemOf(attempt);
    if (!item) continue;
    const now: Standing = snippets.get(item.snippet) ?? { lastAt: "", known: false, answered: new Map() };
    const review = attempt.review ?? countsAsReview(now, item);
    if (review) reviews.push(attempt);
    now.lastAt = attempt.submittedAt;
    if (!isStale(attempt)) now.answered.set(draftKey(item), { lastAt: attempt.submittedAt, reviewed: review || (now.answered.get(draftKey(item))?.reviewed ?? false) });
    if (isRated(attempt, item) && (item.kind !== "deeper" || review)) {
      now.known = true;
      if (overall(attempt) !== "correct") now.missedAt = attempt.submittedAt;
      else if (isFollowUp(item)) delete now.missedAt;
    }
    snippets.set(item.snippet, now);
  }
  // Without its follow-up, a mistake can't be cleared, so the snippet comes back for review instead.
  for (const [snippet, standing] of snippets) if (isOut(progress, followUpOf(snippet))) delete standing.missedAt;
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

export interface Review { snippet: string; item: Item; dueOn: Date }

/**
 * The question to review next about a snippet: its follow-up if that is still new, then the "Go deeper" questions that
 * are still new and whose main question has been answered, then whatever hasn't been reviewed yet, then the one reviewed
 * longest ago. Archived questions don't come back, because newer ones replaced them. Neither do questions that the learner
 * rated unclear or dropped, so there may be nothing left to review.
 */
function nextForm(progress: Progress, snippet: string, { answered }: Standing): { item: Item; again: boolean } | undefined {
  const items = ITEMS.filter((item) => item.snippet === snippet && item.kind !== "archived" && !isOut(progress, item));
  const followUp = items.find((item) => item.kind === "followUp");
  if (followUp && !answered.has(draftKey(followUp))) return { item: followUp, again: false };
  const newDeeper = items.find((item) => item.kind === "deeper" && !answered.has(draftKey(item)) && answered.has(draftKey(findItem(item.id, "main")!)));
  if (newDeeper) return { item: newDeeper, again: false };
  const forms = items.filter((item) => answered.has(draftKey(item)))
    .map((item) => ({ item, again: answered.get(draftKey(item))!.reviewed, lastAt: answered.get(draftKey(item))!.lastAt }));
  return forms.sort((a, b) => Number(a.again) - Number(b.again) || Date.parse(a.lastAt) - Date.parse(b.lastAt))[0];
}

/**
 * Snippets without an open mistake come back for review, one question about each at a time, the longest unseen first.
 * Questions that have been reviewed before wait until every other one has been, and then all of them come around again.
 * `ready` keeps to the wait and the daily limit, and is empty while a follow-up is due. `next` ignores all three.
 * `nextOn` is the day of the next review when none is ready.
 */
export function reviews(progress: Progress, now: Date): { ready: Review[]; next?: Review; nextOn?: Date } {
  const { snippets, reviews: done } = standings(progress);
  const today = daysAfter(now, 0);
  const queue = [...snippets]
    .filter(([, s]) => s.known && !s.missedAt)
    .flatMap(([snippet, s]) => {
      const form = nextForm(progress, snippet, s);
      return form ? [{ ...form, snippet, lastAt: Date.parse(s.lastAt), dueOn: daysAfter(s.lastAt, REVIEW_AFTER_DAYS) }] : [];
    })
    .sort((a, b) => Number(a.again) - Number(b.again) || a.lastAt - b.lastAt)
    .map(({ snippet, item, dueOn }): Review => ({ snippet, item, dueOn }));
  const next = queue[0];
  if (!next) return { ready: [] };
  const left = REVIEWS_PER_DAY - done.filter((a) => daysAfter(a.submittedAt, 0).getTime() === today.getTime()).length;
  const blocked = left <= 0 || mistakes(progress).some((m) => m.dueOn <= now);
  const ready = blocked ? [] : queue.filter((r) => r.dueOn <= now).slice(0, left);
  if (ready.length > 0) return { ready, next };
  const dueOn = new Date(Math.min(...queue.map((r) => r.dueOn.getTime())));
  return { ready, next, nextOn: dueOn <= now ? daysAfter(now, 1) : dueOn };
}

/** The ids of the answers that were given as reviews. */
export const reviewIds = (progress: Progress) => new Set(standings(progress).reviews.map((a) => a.id));

/** True when answering this item now would be a review. */
export const wouldBeReview = (progress: Progress, item: Item, asReview: boolean) =>
  countsAsReview(standings(progress).snippets.get(item.snippet), item, asReview);

/** An attempt that was submitted but still has written answers to rate. */
export const unfinished = (progress: Progress) =>
  progress.attempts.findLast((a) => {
    const item = itemOf(a);
    return item !== undefined && !isRated(a, item);
  });

export const latest = (progress: Progress, item: Item) =>
  progress.attempts.findLast((a) => a.exerciseId === item.id && a.part === item.part);

/** True when the question still has to be asked: it has no answer in its current wording, and wasn't rated unclear or dropped. */
export const isOpen = (progress: Progress, item: Item) =>
  !isOut(progress, item) && !progress.attempts.some((a) => a.exerciseId === item.id && a.part === item.part && !isStale(a));

/** The latest answer to a round's question, leaving out reviews, so that a finished round keeps its result. */
export function roundAnswer(progress: Progress, item: Item) {
  const reviewed = reviewIds(progress);
  return progress.attempts.findLast((a) => a.exerciseId === item.id && a.part === item.part && !reviewed.has(a.id) && !isStale(a));
}

export interface Round { number: number; items: Item[]; next: Item | undefined }

/** True when no question about any of the round's snippets has been answered yet. */
export function isAllNew(progress: Progress, round: Item[]) {
  const seen = new Set(progress.attempts.map((a) => itemOf(a)?.snippet));
  return round.every((item) => !seen.has(item.snippet));
}

/**
 * The round in progress, or the last one when every question at the level is done. A round that was started is finished
 * first. Then come rounds on new code, before older code returns with other questions, so rounds aren't always in number order.
 */
export function currentRound(progress: Progress, level: number): Round | undefined {
  const all = rounds(level);
  const open = all.filter((round) => round.some((item) => isOpen(progress, item)));
  const round = open.find((r) => r.some((item) => roundAnswer(progress, item))) ?? open.find((r) => isAllNew(progress, r)) ?? open[0];
  const index = round ? all.indexOf(round) : all.length - 1;
  const items = all[index];
  return items && { number: index + 1, items, next: items.find((item) => isOpen(progress, item)) };
}

/** The number of the round this question belongs to, if every question in it has now been answered or taken out. */
export function finishedRound(progress: Progress, item: Item): number | undefined {
  const index = rounds(item.level).findIndex((round) => round.includes(item));
  const done = index !== -1 && rounds(item.level)[index]!.every((other) => !isOpen(progress, other));
  return done ? index + 1 : undefined;
}

/** How many of a level's practice questions are done. Reworded questions count as not answered yet, because they are asked again. */
export function answeredSoFar(progress: Progress, level: number) {
  const items = rounds(level).flat();
  return { done: items.filter((item) => !isOpen(progress, item)).length, total: items.length };
}

/** How many practice questions were fully correct, in all and by type. The latest answer to each question counts, except reviews. */
export function results(progress: Progress) {
  const answers = new Map<string, { type: ExerciseType; correct: boolean }>();
  const reviewed = reviewIds(progress);
  for (const attempt of progress.attempts) {
    const item = itemOf(attempt);
    if (item?.kind === "question" && !reviewed.has(attempt.id) && isRated(attempt, item)) answers.set(item.id, { type: item.type, correct: overall(attempt) === "correct" });
  }
  const count = (list: { correct: boolean }[]) => ({ right: list.filter((a) => a.correct).length, total: list.length });
  const all = [...answers.values()];
  const types = (Object.keys(TYPES) as ExerciseType[]).map((type) => ({ type, ...count(all.filter((a) => a.type === type)) }));
  return { ...count(all), types: types.filter((t) => t.total > 0) };
}
