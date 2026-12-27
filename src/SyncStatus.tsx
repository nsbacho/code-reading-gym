import { SERVER } from "./feedback";
import { Icon } from "./Icon";
import { useSyncStatus } from "./useSync";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateAndTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function when(iso: string) {
  const at = new Date(iso);
  return at.toDateString() === new Date().toDateString() ? `at ${time.format(at)}` : `on ${dateAndTime.format(at)}`;
}

/** A short form for the top of every screen. The home screen has the full form, which adds the time or offers to turn sync on. */
export function SyncMark({ full }: { full?: boolean }) {
  const { state, at } = useSyncStatus();
  if (!SERVER || (state === "off" && !full)) return null;
  const text = { off: "Turn on sync", done: full && at ? `Synced ${when(at)}` : "Synced", working: "Syncing…", problem: "Not synced" }[state];
  return <a className={`sync-mark ${state}`} href="#/ai">{text}</a>;
}

/** The icon for the top of a question. */
export function SyncIcon() {
  const { state } = useSyncStatus();
  if (!SERVER || state === "off") return null;
  const [icon, text] = ({ done: ["synced", "Synced"], working: ["syncing", "Syncing…"], problem: ["unsynced", "Not synced"] } as const)[state];
  return <a className={`sync-mark icon-button ${state}`} href="#/ai" data-name={text}><Icon name={icon} /><span className="unseen">{text}</span></a>;
}

/** The full story, for the settings. */
export function SyncLine() {
  const { state, problem, waiting, at, received, syncNow } = useSyncStatus();
  if (!SERVER || state === "off") return null;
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
