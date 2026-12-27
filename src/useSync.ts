// Keeps this device's progress in step with the learner's other devices. Everything still works without a connection.
import { createContext, type RefObject, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { allowAi, readPasscode, SERVER } from "./feedback";
import { applyReply, SYNC_FORMAT, syncedUpTo, type SyncReply, type SyncRequest, unsent } from "./merge";
import type { Progress } from "./progress";

export interface Sync {
  /** "off" until the learner enters the passcode. */
  state: "off" | "working" | "done" | "problem";
  problem: string;
  /** The number of changes that only this device has. */
  waiting: number;
  /** When this device last synced. */
  at?: string;
  /** The number of answers that came from other devices since the app was last opened or brought back. */
  received: number;
  syncNow: () => void;
}
export const SyncContext = createContext<Sync>({ state: "off", problem: "", waiting: 0, received: 0, syncNow: () => {} });
export const useSyncStatus = () => useContext(SyncContext);

const PROBLEMS: Record<number, string> = {
  401: "The passcode isn't right.",
  409: "The progress on this device belongs to a different passcode.",
  429: "The server is busy. It will try again in a minute.",
};
const AFTER_CHANGE = 1000;
const AFTER_PROBLEM = 60_000;
/** Browsers can finish a small request after the app is put away. */
const SMALL = 60_000;

const isReply = (value: unknown): value is SyncReply => {
  const r = value as SyncReply | null;
  return r !== null && typeof r === "object" && typeof r.person === "string" && typeof r.rev === "number" && Array.isArray(r.items);
};

async function exchange(request: SyncRequest): Promise<SyncReply> {
  const body = JSON.stringify(request);
  let response: Response;
  try {
    response = await fetch(`${SERVER}/sync`, {
      method: "POST", body, keepalive: document.hidden && new Blob([body]).size < SMALL, signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${encodeURIComponent(readPasscode())}` },
    });
  } catch {
    throw new Error("You may be offline.");
  }
  const reply: unknown = await response.json().catch(() => null);
  if (!response.ok || !isReply(reply)) throw new Error(PROBLEMS[response.status] ?? "The server had a problem.");
  return reply;
}

export function useSync(progress: Progress, current: RefObject<Progress>, update: (change: (progress: Progress) => Progress) => void): Sync {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState("");
  const [received, setReceived] = useState(0);
  const [, setTick] = useState(0);
  const busy = useRef(false);
  const again = useRef(false);
  const on = SERVER !== "" && readPasscode() !== "";

  const syncNow = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    do {
      again.current = false;
      const passcode = readPasscode();
      if (SERVER === "" || passcode === "") { setProblem(""); continue; }
      setWorking(true);
      try {
        const { sync } = current.current;
        const items = unsent(current.current);
        const reply = await exchange({ ...(sync && { person: sync.person }), since: syncedUpTo(current.current), items, format: SYNC_FORMAT });
        if (readPasscode() !== passcode) { again.current = true; continue; }
        allowAi(reply.ai);
        if (sync && reply.rev < sync.rev) {
          // The server has lost its record, so send everything again.
          update(({ sync: _old, ...p }) => p);
          again.current = true;
          continue;
        }
        const known = new Set(current.current.attempts.map((a) => a.id));
        const fresh = reply.items.filter((item) => item.kind === "attempt" && !known.has(item.id)).length;
        update((p) => applyReply(p, items, reply, new Date()));
        setReceived((n) => n + fresh);
        setProblem("");
      } catch (error) {
        setProblem((error as Error).message);
      }
    } while (again.current);
    busy.current = false;
    setWorking(false);
    setTick((n) => n + 1);
  }, [current, update]);

  const { attempts, flags, removedFlags, opinions, level, sync } = progress;
  const waiting = useMemo(() => (on ? unsent(current.current).length : 0), [on, attempts, flags, removedFlags, opinions, level, sync, current]);
  // Send changes shortly after they are made.
  useEffect(() => {
    if (waiting === 0) return;
    const timer = setTimeout(syncNow, AFTER_CHANGE);
    return () => clearTimeout(timer);
  }, [waiting, attempts, flags, opinions, level, syncNow]);

  useEffect(() => {
    void syncNow();
    const back = () => { setReceived(0); void syncNow(); };
    const seen = () => {
      if (!document.hidden) back();
      else if (unsent(current.current).length > 0) void syncNow();
    };
    const focused = () => { if (!busy.current) void syncNow(); };
    document.addEventListener("visibilitychange", seen);
    addEventListener("focus", focused);
    addEventListener("online", focused);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      removeEventListener("focus", focused);
      removeEventListener("online", focused);
    };
  }, [current, syncNow]);

  // Try again by itself while the app stays open.
  useEffect(() => {
    if (!problem || working) return;
    const timer = setTimeout(() => { if (!document.hidden) void syncNow(); }, AFTER_PROBLEM);
    return () => clearTimeout(timer);
  }, [problem, working, syncNow]);

  const state = !on ? "off" : problem && !working ? "problem" : working || waiting > 0 || !sync ? "working" : "done";
  return { state, problem, waiting, at: sync?.at, received, syncNow };
}
