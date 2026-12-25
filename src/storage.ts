import { emptyProgress, type Progress } from "./progress";

const KEY = "code-reading-gym/progress";
const DAMAGED = "code-reading-gym/unreadable-progress";

export interface Loaded { progress: Progress; problem: "blocked" | "unreadable" | null }

function isProgress(value: unknown): value is Progress {
  const p = value as Progress | null;
  return p !== null && typeof p === "object" && p.version === 1 && Array.isArray(p.attempts) && Array.isArray(p.flags)
    && typeof p.drafts === "object" && p.drafts !== null;
}

export function load(): Loaded {
  let text: string | null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return { progress: emptyProgress(), problem: "blocked" };
  }
  if (text === null) return { progress: emptyProgress(), problem: null };
  try {
    const value: unknown = JSON.parse(text);
    if (isProgress(value)) return { progress: value, problem: null };
  } catch {
    // Handled below.
  }
  // Keep the unreadable copy, because the next save replaces the original.
  try { localStorage.setItem(DAMAGED, text); } catch { /* Nothing more can be done. */ }
  return { progress: emptyProgress(), problem: "unreadable" };
}

/** Returns false when the browser refused to save. */
export function save(progress: Progress): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}
