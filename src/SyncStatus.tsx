import { SERVER } from "./feedback";
import { useSyncStatus } from "./useSync";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateAndTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function when(iso: string) {
  const at = new Date(iso);
  return at.toDateString() === new Date().toDateString() ? `at ${time.format(at)}` : `on ${dateAndTime.format(at)}`;
}

/** A short form for the top of every screen. */
export function SyncMark() {
  const { state } = useSyncStatus();
  if (state === "off") return null;
  return <a className={`sync-mark ${state}`} href="#/ai">{state === "done" ? "Synced" : state === "working" ? "Syncing…" : "Not synced"}</a>;
}

/** The full story, for the start page and the settings. */
export function SyncLine({ settings }: { settings?: boolean }) {
  const { state, problem, waiting, at, received, syncNow } = useSyncStatus();
  if (!SERVER) return null;
  if (state === "off") return settings ? null : <p className="sync">This device isn't syncing. <a href="#/ai">Turn on sync</a></p>;
  return (
    <div className="sync">
      <p role="status">
        <strong className={`sync-mark ${state}`}>{state === "done" ? `Synced ${when(at!)}` : state === "working" ? "Syncing…" : "Not synced"}</strong>{state !== "working" && "."}
        {state === "problem" && <> {problem}{waiting > 0 && ` ${waiting} ${waiting === 1 ? "change is" : "changes are"} saved here and will sync later.`}{at && ` Last synced ${when(at)}.`}</>}
        {state !== "problem" && received > 0 && <> {received} {received === 1 ? "answer" : "answers"} came from your other devices.</>}
      </p>
      <button type="button" className="quiet" disabled={state === "working"} onClick={syncNow}>Sync now</button>
    </div>
  );
}
