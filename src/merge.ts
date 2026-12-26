// Combines the progress of several devices. The app and the server both use this file, so they always agree on the result.
import type { Attempt, Flag, Progress, Rating } from "./progress";

/** One thing that is synced. Drafts, scratch pad notes and the passcode stay on the device. */
export type Item =
  | { kind: "attempt"; id: string; body: Attempt }
  /** A removed flag is kept as a mark, so that a device that still has the flag removes it too. */
  | { kind: "flag"; id: string; body: Flag | { removed: true } }
  | { kind: "level"; id: "level"; body: { level: number; at: string } };

/** What the app sends: everything the server hasn't confirmed, and the last revision it received. */
export interface SyncRequest { person?: string; since: number; items: Item[] }
/** `ai` says whether this person may use AI feedback. `items` holds everything newer than `since`. */
export interface SyncReply { person: string; ai: boolean; rev: number; items: Item[] }

/** The learner's own rating wins over the AI's. Otherwise the newer one wins. */
function betterRating(a: Rating, b: Rating | undefined): Rating {
  if (!b) return a;
  if ((a.by === "self") !== (b.by === "self")) return a.by === "self" ? a : b;
  return b.at > a.at ? b : a;
}

function mergeAttempts(a: Attempt, b: Attempt): Attempt {
  const ratings = { ...a.ratings };
  for (const [id, rating] of Object.entries(b.ratings)) ratings[id] = betterRating(rating, ratings[id]);
  const merged: Attempt = { ...a, ratings };
  if (b.ai) merged.ai = { ...a.ai, ...Object.fromEntries(Object.entries(b.ai).filter(([id]) => !a.ai?.[id])) };
  if (b.asked) {
    merged.asked = { ...a.asked };
    for (const [id, asked] of Object.entries(b.asked)) {
      const known = a.asked?.[id] ?? [];
      merged.asked[id] = [...known, ...asked.filter((x) => !known.some((y) => y.ask === x.ask && y.reply === x.reply))];
    }
  }
  return merged;
}

/** Merges two versions of the same item. Nothing from `a` changes unless `b` adds or improves something. */
export function mergeItems(a: Item, b: Item): Item {
  if (a.kind === "attempt" && b.kind === "attempt") return { ...a, body: mergeAttempts(a.body, b.body) };
  if (a.kind === "flag" && b.kind === "flag") return "removed" in b.body && !("removed" in a.body) ? b : a;
  if (a.kind === "level" && b.kind === "level") return b.body.at > a.body.at ? b : a;
  return a;
}

export const keyOf = (item: Item) => `${item.kind}/${item.id}`;

export function toItems(progress: Progress): Item[] {
  return [
    ...progress.attempts.map((body): Item => ({ kind: "attempt", id: body.id, body })),
    ...progress.flags.map((body): Item => ({ kind: "flag", id: body.id, body })),
    ...(progress.removedFlags ?? []).map((id): Item => ({ kind: "flag", id, body: { removed: true } })),
    ...(progress.level === null ? [] : [{ kind: "level", id: "level", body: { level: progress.level, at: progress.levelAt ?? "" } } as Item]),
  ];
}

function fromItems(progress: Progress, items: Item[]): Progress {
  const attempts: Attempt[] = [];
  const flags: Flag[] = [];
  const removedFlags: string[] = [];
  let { level, levelAt } = progress;
  for (const item of items) {
    if (item.kind === "attempt") attempts.push(item.body);
    else if (item.kind === "level") ({ level, at: levelAt } = item.body);
    else if ("removed" in item.body) removedFlags.push(item.id);
    else flags.push(item.body);
  }
  // Rounds and mistakes depend on the order in which the answers were given.
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  attempts.sort((a, b) => order(a.submittedAt, b.submittedAt));
  flags.sort((a, b) => order(a.at, b.at));
  return { ...progress, attempts, flags, removedFlags, level, ...(levelAt !== undefined && { levelAt }) };
}

/** A short fingerprint (cyrb53) of what the server is known to have. It shows which items still have to be sent. */
export function fingerprint(item: Item): string {
  const text = JSON.stringify(item.body);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function unsent(progress: Progress): Item[] {
  const confirmed = progress.sync?.confirmed ?? {};
  return toItems(progress).filter((item) => confirmed[keyOf(item)] !== fingerprint(item));
}

/** Adds the server's reply to the progress, which may have changed since `sent` was sent. */
export function applyReply(progress: Progress, sent: Item[], reply: SyncReply, now: Date): Progress {
  const confirmed = { ...progress.sync?.confirmed };
  for (const item of [...sent, ...reply.items]) confirmed[keyOf(item)] = fingerprint(item);
  const items = new Map(toItems(progress).map((item) => [keyOf(item), item]));
  for (const item of reply.items) {
    const mine = items.get(keyOf(item));
    items.set(keyOf(item), mine ? mergeItems(item, mine) : item);
  }
  return { ...fromItems(progress, [...items.values()]), sync: { person: reply.person, rev: reply.rev, at: now.toISOString(), confirmed } };
}
