import { type Exercise, type PartName, partOf, TYPE_ORDER } from "./content";
import { type Answer, mark, type Verdict } from "./marking";

/** Who decided a rating. "ai" is reserved for later AI feedback. */
export type RatedBy = "app" | "self" | "ai";
export interface Rating { verdict: Verdict; by: RatedBy; at: string }

/** One submitted exercise or follow-up. Answers are kept in full so that they can be reviewed again later. */
export interface Attempt {
  id: string;
  exerciseId: string;
  part: PartName;
  submittedAt: string;
  answers: Record<string, Answer>;
  ratings: Record<string, Rating>;
}

export interface Flag { id: string; exerciseId: string; part: PartName; note: string; at: string }

export interface Progress {
  version: 1;
  level: number | null;
  attempts: Attempt[];
  /** Answers typed but not submitted yet, by "exercise/part". */
  drafts: Record<string, Record<string, Answer>>;
  flags: Flag[];
}

export const emptyProgress = (): Progress => ({ version: 1, level: null, attempts: [], drafts: {}, flags: [] });

export const draftKey = (exerciseId: string, part: PartName) => `${exerciseId}/${part}`;

export function submit(exercise: Exercise, part: PartName, answers: Record<string, Answer>, now: Date, id: string): Attempt {
  const at = now.toISOString();
  const ratings: Attempt["ratings"] = {};
  for (const q of partOf(exercise, part).questions) {
    const { verdict } = mark(q.answer, answers[q.id]!);
    if (verdict) ratings[q.id] = { verdict, by: "app", at };
  }
  return { id, exerciseId: exercise.id, part, submittedAt: at, answers, ratings };
}

export const isRated = (attempt: Attempt, exercise: Exercise) =>
  partOf(exercise, attempt.part).questions.every((q) => attempt.ratings[q.id]);

/** The weakest rating decides the result of the whole exercise. */
export function overall(attempt: Attempt): Verdict {
  const verdicts = Object.values(attempt.ratings).map((r) => r.verdict);
  if (verdicts.every((v) => v === "correct")) return "correct";
  return verdicts.every((v) => v === "missed") ? "missed" : "partly";
}

export interface Mistake { exercise: Exercise; dueOn: Date }

const nextDay = (iso: string) => {
  const day = new Date(iso);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
};

/**
 * An exercise joins the list when it wasn't fully correct, and leaves it when its follow-up is.
 * The follow-up is due from the day after the latest try.
 */
export function mistakes(progress: Progress, exercises: Exercise[]): Mistake[] {
  const found = new Map<string, Mistake>();
  for (const attempt of progress.attempts) {
    const exercise = exercises.find((e) => e.id === attempt.exerciseId);
    if (!exercise || !isRated(attempt, exercise)) continue;
    if (overall(attempt) !== "correct") found.set(exercise.id, { exercise, dueOn: nextDay(attempt.submittedAt) });
    else if (attempt.part === "followUp") found.delete(exercise.id);
  }
  return [...found.values()].sort((a, b) => a.dueOn.getTime() - b.dueOn.getTime());
}

/** An attempt that was submitted but still has written answers to rate. */
export const unfinished = (progress: Progress, exercises: Exercise[]) =>
  progress.attempts.findLast((a) => {
    const exercise = exercises.find((e) => e.id === a.exerciseId);
    return exercise !== undefined && !isRated(a, exercise);
  });

/** The exercises of a level in rounds of eight, one of each type where possible. */
export function rounds(exercises: Exercise[], level: number): Exercise[][] {
  const byType = TYPE_ORDER.map((type) => exercises.filter((e) => e.level === level && e.type === type));
  const count = Math.max(0, ...byType.map((list) => list.length));
  return Array.from({ length: count }, (_, i) => byType.flatMap((list) => list[i] ?? []));
}

export const latestMain = (progress: Progress, exerciseId: string) =>
  progress.attempts.findLast((a) => a.exerciseId === exerciseId && a.part === "main");

export interface Round { number: number; exercises: Exercise[]; next: Exercise | undefined }

/** The round in progress, or the last one when every exercise at the level is done. */
export function currentRound(progress: Progress, exercises: Exercise[], level: number): Round | undefined {
  const all = rounds(exercises, level);
  const open = all.findIndex((round) => round.some((e) => !latestMain(progress, e.id)));
  const index = open === -1 ? all.length - 1 : open;
  const round = all[index];
  return round && { number: index + 1, exercises: round, next: round.find((e) => !latestMain(progress, e.id)) };
}

/** The round that this exercise belongs to, if every exercise in it has now been done. */
export function finishedRound(progress: Progress, exercises: Exercise[], exercise: Exercise): Round | undefined {
  const all = rounds(exercises, exercise.level);
  const index = all.findIndex((round) => round.some((e) => e.id === exercise.id));
  const round = all[index];
  if (!round || round.some((e) => !latestMain(progress, e.id))) return undefined;
  return { number: index + 1, exercises: round, next: undefined };
}
