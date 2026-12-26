// Scratch pad notes. They belong to a question while it is open, move to its feedback, and are then thrown away.
// They stay on this device and are never sent to the AI.

/** Positions are in units of 1/1000 of the pad's width, so notes keep their shape when the screen turns. */
export type Stroke =
  | { tool: "pen" | "eraser"; /** x, y and pressure from 0 to 100, one after another. */ points: number[] }
  | { tool: "clear" };

const PREFIX = "code-reading-gym/scratch/";
// Bigger notes last only until the app is closed, so that they can't use up the space for saved progress.
const LARGEST = 1_000_000;
const open = new Map<string, Stroke[]>();

export const questionPad = (draftKey: string) => `question/${draftKey}`;
export const feedbackPad = (attemptId: string) => `feedback/${attemptId}`;

export function readNotes(pad: string): Stroke[] {
  const known = open.get(pad);
  if (known) return known;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + pad) ?? "[]");
    return Array.isArray(saved) ? saved as Stroke[] : [];
  } catch {
    return [];
  }
}

export function writeNotes(pad: string, strokes: Stroke[]) {
  open.set(pad, strokes);
  try {
    const text = JSON.stringify(strokes);
    if (strokes.length === 0 || text.length > LARGEST) localStorage.removeItem(PREFIX + pad);
    else localStorage.setItem(PREFIX + pad, text);
  } catch { /* The notes still work until the app is closed. */ }
}

export function moveNotes(from: string, to: string) {
  const strokes = readNotes(from);
  writeNotes(from, []);
  open.delete(from);
  if (hasInk(strokes)) writeNotes(to, strokes);
}

/** Throws away the notes of every feedback screen except the one being shown. */
export function forgetFeedbackNotes(shown?: string) {
  const old = (pad: string) => pad.startsWith("feedback/") && pad !== shown;
  for (const pad of [...open.keys()]) if (old(pad)) open.delete(pad);
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX) && old(key.slice(PREFIX.length))) localStorage.removeItem(key);
  } catch { /* Nothing was saved. */ }
}

/** What is left to draw after the last time the pad was cleared. */
export const visible = (strokes: Stroke[]) => strokes.slice(strokes.findLastIndex((s) => s.tool === "clear") + 1);
export const hasInk = (strokes: Stroke[]) => visible(strokes).some((s) => s.tool === "pen");
