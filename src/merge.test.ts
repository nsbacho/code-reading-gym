import { expect, test } from "vitest";
import { ProgressRecord } from "../server/src/record";
import { recordStorage } from "../tests/record-storage.mjs";
import { rounds } from "./content";
import { clearHandled } from "./flags";
import { applyReply, unsent } from "./merge";
import { type Attempt, currentRound, emptyProgress, mistakes, type Progress } from "./progress";

const at = (minute: number) => new Date(Date.UTC(2027, 0, 4, 10, minute)).toISOString();
const [round] = rounds(2);
const attempt = (index: number, minute: number, verdict: "correct" | "missed" = "correct", id = `${index}-${minute}`): Attempt => {
  const item = round![index]!;
  const q = item.questions[0]!.id;
  return { id, exerciseId: item.id, part: "main", submittedAt: at(minute), answers: {}, ratings: { [q]: { verdict, by: "app", at: at(minute) } } };
};
const device = (...attempts: Attempt[]): Progress => ({ ...emptyProgress(), attempts });

/** One sync. `during` is what the learner does while the request is on its way. */
function sync(record: ProgressRecord, progress: Progress, during: (p: Progress) => Progress = (p) => p): Progress {
  const items = unsent(progress);
  const reply = record.sync(JSON.parse(JSON.stringify({ since: progress.sync?.rev ?? 0, items })));
  return applyReply(during(progress), items, { person: "owner", ai: true, ...reply }, new Date());
}
const shared = ({ attempts, flags, removedFlags, level }: Progress) => ({ attempts, flags, removedFlags, level });
const newRecord = () => new ProgressRecord({ storage: recordStorage() });

test("the first sync combines three devices without losing anything, in the order of answering", () => {
  const record = newRecord();
  const draft = { "x/main": { q: { kind: "output" as const, text: "half" } } };
  let mac: Progress = { ...device(attempt(0, 1), attempt(1, 9, "missed")), drafts: draft };
  let pad = device(attempt(0, 5, "missed"), attempt(2, 6));
  let phone = device(attempt(3, 2));
  mac = sync(record, mac);
  pad = sync(record, pad);
  phone = sync(record, phone);
  mac = sync(record, mac);
  pad = sync(record, pad);
  expect(mac.attempts.map((a) => a.submittedAt)).toEqual([at(1), at(2), at(5), at(6), at(9)]);
  expect(mac.drafts).toEqual(draft);
  expect(shared(pad)).toEqual(shared(mac));
  expect(shared(phone)).toEqual(shared(mac));
  for (const p of [mac, pad, phone]) {
    expect(currentRound(p, 2)!.next).toBe(round![4]);
    expect(mistakes(p)).toHaveLength(2);
    expect(unsent(p)).toEqual([]);
  }
});

test("a change made while syncing is sent the next time", () => {
  const record = newRecord();
  let mac = sync(record, device(attempt(0, 1)), (p) => ({ ...p, attempts: [...p.attempts, attempt(1, 2)] }));
  expect(unsent(mac).map((i) => i.id)).toEqual(["1-2"]);
  mac = sync(record, mac);
  expect(unsent(mac)).toEqual([]);
  expect(sync(record, device()).attempts).toHaveLength(2);
});

test("changes to the same answer on two devices are combined, and the learner's rating beats the AI's", () => {
  const record = newRecord();
  const start = { ...attempt(0, 1), ratings: {} };
  let mac = sync(record, device(start));
  let pad = sync(record, device());
  const reply = { verdict: "missed" as const, right: "", fix: "No", counterexample: "" };
  const change = (p: Progress, more: Partial<Attempt>) => ({ ...p, attempts: [{ ...p.attempts[0]!, ...more }] });
  mac = change(mac, { ratings: { q: { verdict: "correct", by: "self", at: at(3) } }, asked: { q: [{ ask: "A", reply: "1" }] } });
  pad = change(pad, { ratings: { q: { verdict: "missed", by: "ai", at: at(4) } }, ai: { q: reply }, asked: { q: [{ ask: "B", reply: "2" }] } });
  pad = sync(record, pad);
  mac = sync(record, mac);
  pad = sync(record, pad);
  expect(shared(pad)).toEqual(shared(mac));
  expect(pad.attempts[0]).toMatchObject({ ratings: { q: { verdict: "correct", by: "self" } }, ai: { q: reply } });
  expect(pad.attempts[0]!.asked!.q!.map((x) => x.ask).sort()).toEqual(["A", "B"]);
  expect([...unsent(mac), ...unsent(pad)]).toEqual([]);
});

test("a removed flag disappears everywhere, and the newest level counts", () => {
  const record = newRecord();
  const flag = { id: "f", exerciseId: "x", part: "main" as const, note: "", at: at(1) };
  let mac = sync(record, { ...device(), flags: [flag], level: 2, levelAt: at(1) });
  let pad = sync(record, { ...device(), level: 3, levelAt: at(2) });
  expect(pad.flags).toEqual([flag]);
  pad = sync(record, { ...pad, flags: [], removedFlags: ["f"] });
  mac = sync(record, mac);
  expect(shared(mac)).toEqual(shared(pad));
  expect(mac).toMatchObject({ flags: [], level: 3 });
});

test("a handled flag disappears everywhere, even on a device with an older app, and other flags stay", () => {
  const record = newRecord();
  const flag = (id: string, exerciseId: string, minute: number) => ({ id, exerciseId, part: "main" as const, note: "", at: at(minute) });
  const list = { ids: ["1a2b3c4d"], older: [{ exerciseId: "x", part: "main", until: at(5) }] };
  const flags = [flag("1a2b3c4d-9", "y", 1), flag("old", "x", 5), flag("later", "x", 6), flag("other", "y", 2)];
  let older = sync(record, { ...device(), flags });
  const updated = sync(record, clearHandled(sync(record, device()), list));
  older = sync(record, older);
  for (const p of [updated, older]) expect(p.flags.map((f) => f.id)).toEqual(["other", "later"]);
  expect(clearHandled(updated, list)).toBe(updated);
});
