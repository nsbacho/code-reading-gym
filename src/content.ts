// The exercise format, as described in docs/exercise-format.md, and the exercises built into the app.

export interface Slip { says: string; why: string }
export interface CaseRow { input: string; expected?: string; throws?: string; why: string }

export type AnswerKey =
  | { kind: "explain"; model: string; lookFor: string[]; slips: Slip[] }
  | { kind: "cases"; rows: CaseRow[] }
  | { kind: "output"; expected: string; commonWrong: { text: string; why: string }[] }
  | { kind: "trace"; columns: string[]; rows: string[][]; commonWrong: { rows: string[][]; why: string }[] };

export interface Question { id: string; prompt: string; explanation?: string; answer: AnswerKey }

export interface Part { intro?: string; code: string[]; usage?: string[]; questions: Question[] }

export interface Exercise extends Part {
  id: string;
  status: "draft" | "ready";
  type: ExerciseType;
  level: number;
  title: string;
  topics: string[];
  trap: string;
  picture?: string[];
  takeaway: string;
  followUp: Part;
}

export type PartName = "main" | "followUp";

export const TYPES = {
  "output-prediction": "Output prediction",
  "code-tracing": "Code tracing",
  references: "Objects and references",
  "algorithm-recognition": "Algorithm recognition",
  summarizing: "Code summarization",
  "logical-error": "Logical error detection",
  "edge-cases": "Edge-case analysis",
  "comparing-solutions": "Comparing solutions",
} as const;
export type ExerciseType = keyof typeof TYPES;
export const TYPE_ORDER = Object.keys(TYPES) as ExerciseType[];

const packs = import.meta.glob<{ exercises: Exercise[] }>("../content/java/*.json", { eager: true, import: "default" });
export const EXERCISES: Exercise[] = Object.keys(packs).sort().flatMap((path) => packs[path]!.exercises);

export const LEVELS = [...new Set(EXERCISES.map((e) => e.level))].sort((a, b) => a - b);

export const findExercise = (id: string) => EXERCISES.find((e) => e.id === id);
export const partOf = (exercise: Exercise, name: PartName): Part => (name === "main" ? exercise : exercise.followUp);
