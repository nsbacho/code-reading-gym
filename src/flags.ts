// Removes flagged problems that have been fixed. The list of them ships with the app, so a flag goes away together with its fix.
import handled from "../content/handled-flags.json";
import type { Flag, Progress } from "./progress";

export interface Handled {
  /** The short ids that "Copy all" shows. */
  ids: string[];
  /** Flags copied before the text held an id: every flag on this question up to this time. */
  older: { exerciseId: string; part: string; until: string }[];
}

export const shortId = (flag: Flag) => flag.id.slice(0, 8);

export const isHandled = (flag: Flag, { ids, older }: Handled = handled) => ids.includes(shortId(flag))
  || older.some((o) => o.exerciseId === flag.exerciseId && o.part === flag.part && Date.parse(flag.at) <= Date.parse(o.until));

/** Marks the flags as removed instead of only dropping them, so that sync removes them on every device. */
export function removeFlags(progress: Progress, remove: (flag: Flag) => boolean): Progress {
  const gone = progress.flags.filter(remove);
  if (gone.length === 0) return progress;
  return { ...progress, flags: progress.flags.filter((f) => !gone.includes(f)), removedFlags: [...(progress.removedFlags ?? []), ...gone.map((f) => f.id)] };
}

export const clearHandled = (progress: Progress, list: Handled = handled) => removeFlags(progress, (flag) => isHandled(flag, list));
