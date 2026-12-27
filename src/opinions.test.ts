import { expect, test, vi } from "vitest";
import { ProgressRecord } from "../server/src/record";
import { recordStorage } from "../tests/record-storage.mjs";
import { findItem, followUpOf, type Item, rounds } from "./content";
import { applyReply, type Item as SyncItem, SYNC_FORMAT, syncedUpTo, unsent } from "./merge";
import { type Choice, isBackReworded, isOut, opinionOf, setOpinion } from "./opinions";
import { type Attempt, currentRound, emptyProgress, finishedRound, isOpen, mistakes, type Progress, results, reviews, roundAnswer } from "./progress";

const items = rounds(2)[0]!;
const [first, second] = items as [Item, Item];
const followUp = followUpOf(first.snippet);
const deeper = findItem(first.id, "deeper")!;

const reworded = vi.hoisted(() => [
  { exerciseId: "account-update.array", part: "main", until: "2027-01-05T10:00:00.000Z" },
  { exerciseId: "account-update.follow-up", part: "main", until: "2027-01-05T10:00:00.000Z" },
]);
vi.mock("../content/reworded.json", () => ({ default: reworded }));

// Days after the 5th are later than the rewording.
const on = (day: number) => new Date(Date.UTC(2027, 0, day, 10));
const answer = (item: Item, day: number, good = true, review = false): Attempt => {
  const at = on(day).toISOString();
  return { id: `${item.id}-${item.part}-${day}`, exerciseId: item.id, part: item.part, submittedAt: at, ...(review && { review: true as const }), answers: {}, ratings: { [item.questions[0]!.id]: { verdict: good ? "correct" : "missed", by: "app", at } } };
};
const withAttempts = (...attempts: Attempt[]): Progress => ({ ...emptyProgress(), attempts });
const rate = (progress: Progress, item: Item, choice: Choice | "none", day: number, note = "") => setOpinion(progress, item, choice, note, on(day));

test("the tests reword the questions they think they do", () => {
  expect([first.id, followUp.id]).toEqual(reworded.map((r) => r.exerciseId));
});

test("a dropped or unclear question leaves the reviews, and a good or unrated one stays", () => {
  // Its follow-up, its Go deeper question and the question itself take turns.
  let progress = withAttempts(answer(first, 6));
  const next = () => reviews(progress, on(20)).next?.item;
  expect(next()).toBe(followUp);
  progress = rate(progress, followUp, "good", 7);
  expect(next()).toBe(followUp);
  progress = rate(progress, followUp, "drop", 7);
  expect(next()).toBe(deeper);
  progress = rate(progress, deeper, "unclear", 7);
  expect(next()).toBe(first);
  progress = rate(progress, first, "drop", 7);
  expect(reviews(progress, on(20))).toEqual({ ready: [] });
  expect(results(progress)).toMatchObject({ right: 1, total: 1 });
  progress = rate(progress, first, "none", 8);
  expect(next()).toBe(first);
});

test("without its follow-up, a missed snippet comes back for review instead", () => {
  const missed = withAttempts(answer(first, 6, false));
  expect(mistakes(missed)).toHaveLength(1);
  const dropped = rate(missed, followUp, "drop", 7);
  expect(mistakes(dropped)).toEqual([]);
  expect(reviews(dropped, on(20)).ready.map((r) => r.item)).toEqual([deeper]);
});

test("an unclear question returns to its round once it is reworded, for a new answer and a new rating", () => {
  const before = rate(withAttempts(...items.map((item) => answer(item, 4))), first, "unclear", 5, "What is n?");
  expect(opinionOf(before, first)).toBeUndefined();
  expect(isBackReworded(before, first)).toBe(true);
  expect(roundAnswer(before, first)).toBeUndefined();
  expect(currentRound(before, 2)).toMatchObject({ number: 1, next: first });
  expect(finishedRound(before, second)).toBeUndefined();
  const again = rate({ ...before, attempts: [...before.attempts, answer(first, 6)] }, first, "good", 6);
  expect(isBackReworded(again, first)).toBe(false);
  expect(opinionOf(again, first)).toMatchObject({ choice: "good" });
  expect(currentRound(again, 2)!.number).toBe(2);
});

test("a question rated unclear after the rewording stays away until the next one", () => {
  const progress = rate(withAttempts(answer(first, 6)), first, "unclear", 6);
  expect(isOut(progress, first)).toBe(true);
  expect(isOpen(progress, first)).toBe(false);
  expect(currentRound(progress, 2)!.next).toBe(second);
});

test("a reworded follow-up counts as new", () => {
  const progress = withAttempts(answer(first, 3), answer(followUp, 4));
  expect(reviews(progress, on(20)).next!.item).toBe(followUp);
});

const newRecord = () => new ProgressRecord({ storage: recordStorage() });
function sync(record: ProgressRecord, progress: Progress): Progress {
  const sent = unsent(progress);
  const reply = record.sync(JSON.parse(JSON.stringify({ since: syncedUpTo(progress), items: sent, format: SYNC_FORMAT })));
  return applyReply(progress, sent, { person: "owner", ai: true, ...reply }, new Date());
}

test("the newest rating counts on every device, also when it takes one back", () => {
  const record = newRecord();
  let mac = sync(record, rate(emptyProgress(), second, "good", 6));
  let pad = sync(record, rate(emptyProgress(), second, "drop", 7, "Too easy"));
  mac = sync(record, mac);
  for (const p of [mac, pad]) expect(opinionOf(p, second)).toMatchObject({ choice: "drop", note: "Too easy" });
  mac = sync(record, rate(mac, second, "none", 8));
  pad = sync(record, pad);
  for (const p of [mac, pad]) {
    expect(opinionOf(p, second)).toBeUndefined();
    expect(unsent(p)).toEqual([]);
  }
});

test("a device with an older app gets no ratings, and catches up once it is updated", () => {
  const record = newRecord();
  sync(record, rate(withAttempts(answer(first, 6)), first, "drop", 7));
  // What an app from before ratings sends and keeps.
  const { items: received, rev, ...rest } = record.sync({ since: 0, items: [] as SyncItem[] });
  expect(received.map((i) => i.kind)).toEqual(["attempt"]);
  expect(rest).toEqual({});
  const older = applyReply(emptyProgress(), [], { person: "owner", ai: true, items: received, rev }, new Date());
  const updated = sync(record, older);
  expect(isOut(updated, first)).toBe(true);
  expect(updated.attempts).toHaveLength(1);
  expect(syncedUpTo(updated)).toBe(rev);
});
