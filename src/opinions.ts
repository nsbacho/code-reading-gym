// What the learner thinks of a question, as opposed to how well they answered it. It decides whether the question comes back.
import rewordedList from "../content/reworded.json";
import type { Item, PartName } from "./content";
import { opinionId } from "./merge";
import type { Progress } from "./progress";

export type Choice = "good" | "unclear" | "drop";
/** There is one per question, and the newest counts on every device. "none" takes an earlier choice back. */
export interface Opinion { exerciseId: string; part: PartName; choice: Choice | "none"; note: string; at: string }

type Asked = Pick<Item, "id" | "part">;

const reworded = new Map((rewordedList as { exerciseId: string; part: PartName; until: string }[]).map((r) => [opinionId(r), Date.parse(r.until)]));

/** True when the question has been reworded since. Answers and opinions from before that are about the old wording. */
export const isAboutOldWording = (id: string, at: string) => Date.parse(at) <= (reworded.get(id) ?? -Infinity);

const saved = (progress: Progress, { id, part }: Asked) => progress.opinions?.find((o) => o.exerciseId === id && o.part === part);

/** The learner's opinion of the question as it is worded now. */
export function opinionOf(progress: Progress, item: Asked): (Opinion & { choice: Choice }) | undefined {
  const opinion = saved(progress, item);
  if (!opinion || opinion.choice === "none" || isAboutOldWording(opinionId(opinion), opinion.at)) return undefined;
  return { ...opinion, choice: opinion.choice };
}

/** True when the question was reworded because the learner found it unclear, and they haven't rated it again. */
export function isBackReworded(progress: Progress, item: Asked): boolean {
  const opinion = saved(progress, item);
  return opinion?.choice === "unclear" && isAboutOldWording(opinionId(opinion), opinion.at);
}

/** Unclear questions stay away until they are reworded, and dropped ones for good. */
export const isOut = (progress: Progress, item: Asked) => ["unclear", "drop"].includes(opinionOf(progress, item)?.choice ?? "");

export function setOpinion(progress: Progress, { id, part }: Asked, choice: Opinion["choice"], note: string, now: Date): Progress {
  const others = (progress.opinions ?? []).filter((o) => o.exerciseId !== id || o.part !== part);
  return { ...progress, opinions: [...others, { exerciseId: id, part, choice, note, at: now.toISOString() }] };
}
