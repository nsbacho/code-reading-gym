// The exercise format, as described in docs/exercise-format.md, and the exercises built into the app.
import archive from "../content/archive/level-2-first-version.json";
import level2 from "../content/java/level-2.json";

export interface Slip { says: string; why: string }
export interface CaseRow { input: string; expected?: string; throws?: string; why: string }
export interface WrongValue { text?: string; error?: boolean; why: string }

export type AnswerKey =
  | { kind: "explain"; code?: boolean; model: string; lookFor: string[]; slips: Slip[] }
  | { kind: "value"; expected?: string; throws?: string; canError?: boolean; commonWrong: WrongValue[] }
  | { kind: "output"; expected: string; commonWrong: { text: string; why: string }[] }
  | { kind: "trace"; columns: string[]; rows: string[][]; commonWrong: { rows: string[][]; why: string }[] }
  /** Used only by archived exercises. */
  | { kind: "cases"; rows: CaseRow[] };

export interface Question { id: string; prompt: string; input?: string; explanation?: string; answer: AnswerKey }

export type Change = [from: string, to: string][];
interface DeeperQuestion extends Omit<Question, "id"> {}
interface SnippetQuestion extends Question {
  type: ExerciseType;
  intro?: string;
  change?: Change;
  picture?: string[];
  deeper: DeeperQuestion;
}
/** A piece of code that comes back in later rounds, with a different question each time. */
export interface Snippet {
  id: string;
  level: number;
  title: string;
  intro?: string;
  code: string[];
  usage?: string[];
  takeaway: string;
  questions: SnippetQuestion[];
  followUp: { intro?: string; code: string[]; usage?: string[]; question: Question & { type: ExerciseType } };
}

export type PartName = "main" | "deeper" | "followUp";

/** What one screen shows: some code and what is asked about it. Archived items can hold several questions. */
export interface Item {
  id: string;
  part: PartName;
  kind: "question" | "deeper" | "followUp" | "archived";
  /** The snippet it belongs to. A missed question brings back this snippet's follow-up. */
  snippet: string;
  type: ExerciseType;
  level: number;
  title: string;
  intro?: string;
  code: string[];
  usage?: string[];
  /** True when the code differs from the version shown in the snippet's first round. */
  changed: boolean;
  questions: Question[];
  picture?: string[];
  takeaway: string;
}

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

/** Applies a question's changes to the snippet's code. The checker makes sure each old text appears once. */
export function changedCode(code: string[], usage: string[] | undefined, change: Change = []) {
  const swap = (lines: string[]) => change.reduce((text, [from, to]) => text.replace(from, () => to), lines.join("\n")).split("\n");
  return { code: swap(code), ...(usage && { usage: swap(usage) }) };
}

function itemsOf(snippet: Snippet): Item[] {
  const shared = { snippet: snippet.id, level: snippet.level, takeaway: snippet.takeaway };
  const { question, ...followUpCode } = snippet.followUp;
  return [
    ...snippet.questions.flatMap((q): Item[] => {
      const main: Item = {
        ...shared, ...changedCode(snippet.code, snippet.usage, q.change), id: `${snippet.id}.${q.id}`, part: "main", kind: "question",
        type: q.type, title: snippet.title, intro: q.intro ?? snippet.intro, changed: q.change !== undefined, questions: [q], picture: q.picture,
      };
      return [main, { ...main, part: "deeper", kind: "deeper", picture: undefined, questions: [{ ...q.deeper, id: "deeper" }] }];
    }),
    {
      ...shared, ...followUpCode, id: `${snippet.id}.follow-up`, part: "main", kind: "followUp",
      type: question.type, title: "Same trap, different code", changed: false, questions: [question],
    },
  ];
}

// Listed by hand, because the feedback server also uses this file and can't search folders.
const packs = [level2] as unknown as { snippets: Snippet[] }[];
export const SNIPPETS: Snippet[] = packs.flatMap((pack) => pack.snippets);
export const LEVELS = [...new Set(SNIPPETS.map((s) => s.level))].sort((a, b) => a - b);

// Exercises from before the switch to one question at a time. They are kept so that answers given then can still be read,
// rated and followed up. Never remove an id from here, because saved progress refers to it.
interface ArchivedPart { intro?: string; code: string[]; usage?: string[]; questions: Question[] }
interface Archived extends ArchivedPart { id: string; type: ExerciseType; level: number; title: string; picture?: string[]; takeaway: string; followUp: ArchivedPart }
const RENAMED: Record<string, string> = { "all-positive": "starts-with-a" };
const archivedItems = (archive.exercises as unknown as Archived[]).flatMap((e): Item[] => {
  const shared = { id: e.id, kind: "archived" as const, snippet: RENAMED[e.id] ?? e.id, type: e.type, level: e.level, title: e.title, takeaway: e.takeaway, changed: false };
  const partOf = ({ intro, code, usage, questions }: ArchivedPart) => ({ intro, code, usage, questions });
  return [{ ...shared, ...partOf(e), part: "main", picture: e.picture }, { ...shared, ...partOf(e.followUp), part: "followUp" }];
});

export const ITEMS: Item[] = [...SNIPPETS.flatMap(itemsOf), ...archivedItems];
const byKey = new Map(ITEMS.map((item) => [`${item.id}/${item.part}`, item]));

export const findItem = (id: string, part: PartName) => byKey.get(`${id}/${part}`);
export const followUpOf = (snippet: string) => findItem(`${snippet}.follow-up`, "main")!;
export const findSnippet = (id: string) => SNIPPETS.find((s) => s.id === id);

const LOOKS = ["New code", "Second look", "Third look"];
/** What the learner sees in place of a round number: how many times the code has come up, counting this question. */
export function lookOf(item: Item): string {
  const index = findSnippet(item.snippet)!.questions.findIndex((q) => `${item.snippet}.${q.id}` === item.id);
  return LOOKS[index] ?? `Look ${index + 1}`;
}

/** How many snippets take turns in the same rounds. Add snippets in whole sets, and never reorder or insert into earlier ones. */
export const SET_SIZE = 8;

/**
 * The questions of a level in rounds. Each round asks one question about each snippet of a set, and a new set starts
 * when the rounds of the one before it are done. So new snippets never change the rounds that saved progress refers to.
 * Later rounds of a set start at a different snippet, so the code never comes back in the same place.
 */
export function rounds(level: number): Item[][] {
  const snippets = SNIPPETS.filter((s) => s.level === level);
  const sets = Array.from({ length: Math.ceil(snippets.length / SET_SIZE) }, (_, i) => snippets.slice(i * SET_SIZE, (i + 1) * SET_SIZE));
  return sets.flatMap((set) => {
    const count = Math.max(...set.map((s) => s.questions.length));
    return Array.from({ length: count }, (_, i) => {
      const start = (i * 3) % set.length;
      return [...set.slice(start), ...set.slice(0, start)]
        .flatMap((s) => (s.questions[i] ? [findItem(`${s.id}.${s.questions[i].id}`, "main")!] : []));
    });
  });
}
