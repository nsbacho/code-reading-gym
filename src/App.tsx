import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AnswerForm } from "./AnswerForm";
import { chatText, flagsText } from "./chat";
import { CodePanel } from "./Code";
import { EXERCISES, type Exercise, findExercise, LEVELS, type Part, type PartName, partOf, TYPES } from "./content";
import { Badge, Feedback } from "./Feedback";
import { type Answer, emptyAnswer, isIncomplete, type Verdict } from "./marking";
import {
  type Attempt, currentRound, draftKey, finishedRound, isRated, latestMain, mistakes, overall, type Progress, rounds, submit, unfinished,
} from "./progress";
import { load, save } from "./storage";

type Update = (change: (progress: Progress) => Progress) => void;
interface ScreenProps { progress: Progress; update: Update }

const go = (path: string) => { location.hash = path; };
const swapTo = (path: string) => location.replace(`#${path}`);
const doPath = (exercise: Exercise, part: PartName) => `/do/${exercise.id}/${part}`;
const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const changed = () => { setHash(location.hash); scrollTo(0, 0); };
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  return hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
}

/** The current time, refreshed when the app comes back into view, so follow-ups appear on the right day. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setNow(new Date()); };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  return now;
}

export function App() {
  const [loaded] = useState(load);
  const [progress, setProgress] = useState(loaded.progress);
  const [notSaved, setNotSaved] = useState(loaded.problem === "blocked");
  const latest = useRef(progress);
  const update: Update = useCallback((change) => {
    latest.current = change(latest.current);
    setProgress(latest.current);
    setNotSaved(!save(latest.current));
  }, []);
  useEffect(() => {
    // Another tab saved something, so continue from that instead of overwriting it.
    const changed = () => { latest.current = load().progress; setProgress(latest.current); };
    addEventListener("storage", changed);
    return () => removeEventListener("storage", changed);
  }, []);

  const [screen = "", id = "", extra = ""] = useRoute();
  const props = { progress, update };
  let content: ReactNode = <Home {...props} />;
  const exercise = findExercise(id);
  const attempt = progress.attempts.find((a) => a.id === id);
  if (screen === "do" && exercise && (extra === "main" || extra === "followUp")) content = <Practice key={id + extra} {...props} exercise={exercise} partName={extra} />;
  else if (screen === "review" && attempt && findExercise(attempt.exerciseId)) content = <Review key={id} {...props} attempt={attempt} exercise={findExercise(attempt.exerciseId)!} />;
  else if (screen === "round") content = <RoundSummary {...props} level={Number(id)} number={Number(extra)} />;
  else if (screen === "mistakes") content = <Mistakes {...props} />;
  else if (screen === "past") content = <Past {...props} />;
  else if (screen === "flags") content = <Flags {...props} />;

  return (
    <>
      {notSaved && <p className="banner" role="alert">This browser isn't letting the app save. Your answers will be lost when you close it.</p>}
      {loaded.problem === "unreadable" && <p className="banner" role="alert">Your saved progress couldn't be read, so the app started fresh. A copy of the old data is still stored on this device.</p>}
      {content}
    </>
  );
}

function Page({ title, eyebrow, children, wide }: { title: string; eyebrow?: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => { document.title = `${title} · Code Reading Gym`; }, [title]);
  return (
    <main className={wide ? "wide" : undefined}>
      <a className="home-link" href="#/">Code Reading Gym</a>
      <header>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1></header>
      {children}
    </main>
  );
}

const onAppleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
const onHomeScreen = () => matchMedia("(display-mode: standalone)").matches;

function Home({ progress, update }: ScreenProps) {
  const now = useNow();
  useEffect(() => { document.title = "Code Reading Gym"; }, []);
  const level = progress.level !== null && LEVELS.includes(progress.level) ? progress.level : LEVELS[0]!;
  const round = currentRound(progress, EXERCISES, level)!;
  const open = unfinished(progress, EXERCISES);
  const missed = mistakes(progress, EXERCISES);
  const due = missed.filter((m) => m.dueOn <= now);
  const flags = progress.flags.length;
  return (
    <main className="home">
      <header><h1>Code Reading Gym</h1></header>
      {onAppleTouch() && !onHomeScreen() && (
        <p className="tip"><strong>Add this to your Home Screen before you start.</strong> Tap Share, then Add to Home Screen. Safari can delete progress after a week without a visit, and progress made here won't move to the Home Screen app.</p>
      )}
      {open && (
        <section className="card due">
          <h2>Finish rating your last answers</h2>
          <p>{findExercise(open.exerciseId)!.title}</p>
          <button type="button" className="primary" onClick={() => go(`/review/${open.id}`)}>Continue</button>
        </section>
      )}
      {due.length > 0 && (
        <section className="card due">
          <h2>{count(due.length, "follow-up")} ready</h2>
          <p>Different code, same trap as something you missed.</p>
          <button type="button" className="primary" onClick={() => go(doPath(due[0]!.exercise, "followUp"))}>Try a follow-up</button>
        </section>
      )}
      <section className="card">
        {LEVELS.length > 1 && (
          <div className="levels" role="group" aria-label="Level">{LEVELS.map((l) => (
            <button key={l} type="button" aria-pressed={l === level} onClick={() => update((p) => ({ ...p, level: l }))}>Level {l}</button>
          ))}</div>
        )}
        <h2>Level {level}, round {round.number}</h2>
        <ol className="round">{round.exercises.map((e) => {
          const done = latestMain(progress, e.id);
          return (
            <li key={e.id} className={e === round.next ? "next" : undefined}>
              <span>{TYPES[e.type]}</span>
              {done ? isRated(done, e) ? <Badge verdict={overall(done)} /> : <span className="state">Needs rating</span>
                : e === round.next ? <span className="state">Next</span> : null}
            </li>
          );
        })}</ol>
        {round.next
          ? <button type="button" className="primary" onClick={() => go(doPath(round.next!, "main"))}>Practice {TYPES[round.next.type].toLowerCase()}</button>
          : <><p>You've done every level {level} exercise.</p><button type="button" className="primary" onClick={() => go(`/round/${level}/${round.number}`)}>See how the round went</button></>}
      </section>
      <nav aria-label="More">
        <a href="#/mistakes">Mistakes <span>{missed.length}</span></a>
        <a href="#/past">Past answers <span>{progress.attempts.length}</span></a>
        <a href="#/flags">Flagged problems <span>{flags}</span></a>
      </nav>
    </main>
  );
}

const eyebrow = (exercise: Exercise, part: PartName) => `${TYPES[exercise.type]}, level ${exercise.level}${part === "followUp" ? ", follow-up" : ""}`;

function Practice({ progress, update, exercise, partName }: ScreenProps & { exercise: Exercise; partName: PartName }) {
  const part = partOf(exercise, partName);
  const key = draftKey(exercise.id, partName);
  const draft = progress.drafts[key] ?? {};
  const [asking, setAsking] = useState(false);
  const answers = Object.fromEntries(part.questions.map((q) => [q.id, draft[q.id] ?? emptyAnswer(q.answer)]));
  const blank = part.questions.flatMap((q, i) => (isIncomplete(answers[q.id]!) ? [i + 1] : []));
  const send = () => {
    const attempt = submit(exercise, partName, answers, new Date(), crypto.randomUUID());
    update((p) => {
      const { [key]: _sent, ...drafts } = p.drafts;
      return { ...p, drafts, attempts: [...p.attempts, attempt] };
    });
    swapTo(`/review/${attempt.id}`);
  };
  const change = (id: string, answer: Answer) => {
    setAsking(false);
    update((p) => ({ ...p, drafts: { ...p.drafts, [key]: { ...p.drafts[key], [id]: answer } } }));
  };
  return (
    <Page title={partName === "main" ? exercise.title : "Same trap, different code"} eyebrow={eyebrow(exercise, partName)} wide>
      <Split part={part}>
        <form onSubmit={(e) => { e.preventDefault(); if (blank.length > 0 && !asking) setAsking(true); else send(); }}>
          <ol className="questions">{part.questions.map((q, i) => (
            <li key={q.id}>
              <h2 id={`q-${q.id}`}><span className="number">{i + 1}</span> {q.prompt}</h2>
              <AnswerForm answerKey={q.answer} answer={answers[q.id]!} labelledBy={`q-${q.id}`} onChange={(a) => change(q.id, a)} />
            </li>
          ))}</ol>
          {asking && <p className="tip" role="alert">{blank.length === 1 ? `Question ${blank[0]} isn't finished.` : `Questions ${blank.join(", ")} aren't finished.`} You can't change your answers after you submit.</p>}
          <button type="submit" className="primary">{asking ? "Submit anyway" : "Submit answers"}</button>
        </form>
        <FlagForm update={update} exercise={exercise} part={partName} />
      </Split>
    </Page>
  );
}

const Split = ({ part, children }: { part: Part; children: ReactNode }) => (
  <div className="split">
    <div className="reading">{part.intro && <p className="intro">{part.intro}</p>}<CodePanel part={part} /></div>
    <div className="answers">{children}</div>
  </div>
);

function Review({ progress, update, attempt, exercise }: ScreenProps & { attempt: Attempt; exercise: Exercise }) {
  const now = useNow();
  const part = partOf(exercise, attempt.part);
  const rated = isRated(attempt, exercise);
  const newest = progress.attempts.at(-1)?.id === attempt.id;
  const rate = (questionId: string, verdict: Verdict) => update((p) => ({
    ...p,
    attempts: p.attempts.map((a) => (a.id === attempt.id
      ? { ...a, ratings: { ...a.ratings, [questionId]: { verdict, by: "self", at: new Date().toISOString() } } } : a)),
  }));
  const mistake = mistakes(progress, EXERCISES).find((m) => m.exercise.id === exercise.id);
  const finished = rated && newest && attempt.part === "main" ? finishedRound(progress, EXERCISES, exercise) : undefined;
  const nextDue = mistakes(progress, EXERCISES).find((m) => m.dueOn <= now);
  const next = currentRound(progress, EXERCISES, exercise.level)?.next;
  const left = part.questions.filter((q) => !attempt.ratings[q.id]).length;
  return (
    <Page title={exercise.title} eyebrow={eyebrow(exercise, attempt.part)} wide>
      <Split part={part}>
        <ol className="questions">{part.questions.map((q, i) => (
          <li key={q.id}>
            <h2><span className="number">{i + 1}</span> {q.prompt}</h2>
            {attempt.ratings[q.id] && <Badge verdict={attempt.ratings[q.id]!.verdict} />}
            <Feedback question={q} answer={attempt.answers[q.id] ?? emptyAnswer(q.answer)} rating={attempt.ratings[q.id]} onRate={(v) => rate(q.id, v)} />
          </li>
        ))}</ol>
        {attempt.part === "main" && exercise.picture && <section><h2>Picture it</h2><pre className="picture" tabIndex={0}>{exercise.picture.join("\n")}</pre></section>}
        <section className="takeaway"><h2>Takeaway</h2><p>{exercise.takeaway}</p></section>
        <section className="after" aria-live="polite">
          {!rated ? <p>Rate {count(left, "written answer")} to finish.</p> : (
            <>
              {newest && (mistake
                ? <p>This is on your Mistakes list. A follow-up with different code will be ready {mistake.dueOn <= now ? "now" : day.format(mistake.dueOn)}.</p>
                : attempt.part === "followUp" ? <p>That clears it from your Mistakes list.</p> : <p>All correct.</p>)}
              {finished ? <button type="button" className="primary" onClick={() => go(`/round/${exercise.level}/${finished.number}`)}>See how the round went</button>
                : attempt.part === "followUp" && nextDue ? <button type="button" className="primary" onClick={() => go(doPath(nextDue.exercise, "followUp"))}>Next follow-up</button>
                : next ? <button type="button" className="primary" onClick={() => go(doPath(next, "main"))}>Next exercise</button>
                : <button type="button" className="primary" onClick={() => go("/")}>Back to start</button>}
            </>
          )}
          <CopyButton label="Copy for chat" text={() => chatText(exercise, attempt)} />
        </section>
        <FlagForm update={update} exercise={exercise} part={attempt.part} />
      </Split>
    </Page>
  );
}

function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      <button type="button" onClick={copy}>{state === "copied" ? "Copied" : label}</button>
      {state === "failed" && <label className="manual-copy">Copying didn't work here. Select this text and copy it:<textarea readOnly rows={6} value={text()} onFocus={(e) => e.target.select()} /></label>}
    </>
  );
}

function FlagForm({ update, exercise, part }: { update: Update; exercise: Exercise; part: PartName }) {
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (note === null) {
    return <p className="flag"><button type="button" className="quiet" onClick={() => { setNote(""); setSaved(false); }}>Flag a problem</button>{saved && <span role="status"> Saved to Flagged problems.</span>}</p>;
  }
  const keep = () => {
    update((p) => ({ ...p, flags: [...p.flags, { id: crypto.randomUUID(), exerciseId: exercise.id, part, note: note.trim(), at: new Date().toISOString() }] }));
    setNote(null);
    setSaved(true);
  };
  return (
    <div className="flag open">
      <label>What's wrong or confusing?<textarea rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" onClick={keep}>Save flag</button> <button type="button" className="quiet" onClick={() => setNote(null)}>Cancel</button>
    </div>
  );
}

function RoundSummary({ progress, update, level, number }: ScreenProps & { level: number; number: number }) {
  const exercises = rounds(EXERCISES, level)[number - 1];
  if (!exercises) return <Page title="Round not found"><p>Go back to the start to continue.</p></Page>;
  const results = exercises.map((exercise) => ({ exercise, attempt: latestMain(progress, exercise.id) }));
  const right = results.filter((r) => r.attempt && isRated(r.attempt, r.exercise) && overall(r.attempt) === "correct").length;
  const ready = right * 4 >= exercises.length * 3;
  const higher = LEVELS.find((l) => l > level);
  const moveTo = (l: number) => { update((p) => ({ ...p, level: l })); go("/"); };
  return (
    <Page title={`${right} of ${exercises.length} fully correct`} eyebrow={`Level ${level}, round ${number}`}>
      <ol className="round">{results.map(({ exercise, attempt }) => (
        <li key={exercise.id}>
          {attempt ? <a href={`#/review/${attempt.id}`}>{TYPES[exercise.type]}</a> : <span>{TYPES[exercise.type]}</span>}
          {attempt && isRated(attempt, exercise) ? <Badge verdict={overall(attempt)} /> : <span className="state">Not finished</span>}
        </li>
      ))}</ol>
      {higher === undefined
        ? <p>There are no exercises above level {level} yet. Follow-ups for anything you missed come back from the next day.</p>
        : <><p>{ready ? `You look ready for level ${higher}.` : `Consider staying at level ${level} until your follow-ups are clear.`}</p>
          <p className="actions">
            <button type="button" className={ready ? "primary" : undefined} onClick={() => moveTo(higher)}>Move up to level {higher}</button>
            <button type="button" className={ready ? undefined : "primary"} onClick={() => moveTo(level)}>Stay at level {level}</button>
          </p></>}
      {higher === undefined && <button type="button" className="primary" onClick={() => go("/")}>Back to start</button>}
    </Page>
  );
}

function Mistakes({ progress }: ScreenProps) {
  const now = useNow();
  const list = mistakes(progress, EXERCISES);
  return (
    <Page title="Mistakes">
      {list.length === 0 ? <p>Nothing here. Exercises you don't get fully right will appear with a follow-up for the next day.</p> : (
        <ul className="list">{list.map(({ exercise, dueOn }) => (
          <li key={exercise.id}>
            <div><strong>{exercise.title}</strong><span>{eyebrow(exercise, "main")}</span></div>
            {dueOn <= now ? <button type="button" onClick={() => go(doPath(exercise, "followUp"))}>Try follow-up</button> : <span className="state">Ready {day.format(dueOn)}</span>}
          </li>
        ))}</ul>
      )}
    </Page>
  );
}

function Past({ progress }: ScreenProps) {
  return (
    <Page title="Past answers">
      {progress.attempts.length === 0 ? <p>Answers you submit are kept here with their feedback.</p> : (
        <ul className="list">{progress.attempts.toReversed().map((a) => {
          const exercise = findExercise(a.exerciseId);
          return exercise && (
            <li key={a.id}>
              <div><a href={`#/review/${a.id}`}>{exercise.title}</a><span>{eyebrow(exercise, a.part)}, {day.format(new Date(a.submittedAt))}</span></div>
              {isRated(a, exercise) ? <Badge verdict={overall(a)} /> : <span className="state">Needs rating</span>}
            </li>
          );
        })}</ul>
      )}
    </Page>
  );
}

function Flags({ progress, update }: ScreenProps) {
  return (
    <Page title="Flagged problems">
      {progress.flags.length === 0 ? <p>Tap “Flag a problem” on any exercise to note something confusing or wrong.</p> : (
        <>
          <p>Copy these and paste them into your Claude project to have them fixed.</p>
          <ul className="list">{progress.flags.map((f) => (
            <li key={f.id}>
              <div><strong>{findExercise(f.exerciseId)?.title ?? f.exerciseId}{f.part === "followUp" && ", follow-up"}</strong><span>{f.note || "No note"}</span></div>
              <button type="button" className="quiet" onClick={() => update((p) => ({ ...p, flags: p.flags.filter((x) => x.id !== f.id) }))}>Remove</button>
            </li>
          ))}</ul>
          <CopyButton label="Copy all" text={() => flagsText(progress.flags)} />
        </>
      )}
    </Page>
  );
}
