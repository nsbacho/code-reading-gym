import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AnswerForm, isOneLine } from "./AnswerForm";
import { chatText, describeAnswer, flagsText } from "./chat";
import { HomeTitle } from "./HomeTitle";
import { Icon, IconButton, type IconName, IconNames, Titled } from "./Icon";
import { clearHandled, removeFlags } from "./flags";
import { CodePanel, Prose } from "./Code";
import { findItem, findSnippet, type Item, LEVELS, lookOf, type PartName, type Question, rounds, TYPES } from "./content";
import {
  type AiReply, aiIsOn, askAboutCode, askAboutThinking, askForFeedback, MAX_ANSWER, MAX_EARLIER, readPasscode, savePasscode, SERVER,
} from "./feedback";
import { type AiState, AskBox, Badge, Feedback, Thinking } from "./FeedbackView";
import { type Answer, emptyAnswer, isIncomplete, type Verdict } from "./marking";
import {
  answeredSoFar, type Attempt, currentRound, draftKey, finishedRound, isAllNew, isFollowUp, isOpen, isRated, itemOf, latest, mistakes, overall, type Progress, results, REVIEW_AFTER_DAYS, reviewIds,
  type Review as DueReview, type Round, reviews, roundAnswer, submit, unfinished, wouldBeReview,
} from "./progress";
import { feedbackPad, forgetFeedbackNotes, hasInk, moveNotes, questionPad, readNotes } from "./scratch";
import { type Choice, isBackReworded, opinionOf, setOpinion } from "./opinions";
import { ScratchPad } from "./ScratchPad";
import { load, save } from "./storage";
import { SyncIcon, SyncLine, SyncMark } from "./SyncStatus";
import { SyncContext, useSync, useSyncStatus } from "./useSync";

type Update = (change: (progress: Progress) => Progress) => void;
interface ScreenProps { progress: Progress; update: Update }

const go = (path: string) => { location.hash = path; };
const swapTo = (path: string) => location.replace(`#${path}`);
const doPath = (item: Item) => `/do/${item.id}/${item.part}`;
const reviewPath = (item: Item) => `${doPath(item)}/review`;
const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });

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
  const [progress, setProgress] = useState(() => clearHandled(loaded.progress));
  const [notSaved, setNotSaved] = useState(loaded.problem === "blocked");
  const current = useRef(progress);
  const update: Update = useCallback((change) => {
    current.current = clearHandled(change(current.current));
    setProgress(current.current);
    setNotSaved(!save(current.current));
  }, []);
  useEffect(() => {
    // Another tab saved something, so continue from that instead of overwriting it.
    const changed = () => { current.current = clearHandled(load().progress); setProgress(current.current); };
    addEventListener("storage", changed);
    return () => removeEventListener("storage", changed);
  }, []);

  const sync = useSync(progress, current, update);

  const [screen = "", id = "", extra = "", mode = ""] = useRoute();
  // Scratch pad notes last until the learner leaves the feedback screen.
  useEffect(() => forgetFeedbackNotes(screen === "review" ? feedbackPad(id) : undefined), [screen, id]);
  const props = { progress, update };
  let content: ReactNode = <Home {...props} />;
  const item = screen === "do" ? findItem(id, extra as PartName) : undefined;
  const attempt = progress.attempts.find((a) => a.id === id);
  const answered = attempt && itemOf(attempt);
  if (item) content = <Practice key={id + extra} {...props} item={item} asReview={mode === "review"} />;
  else if (screen === "review" && attempt && answered) content = <Review key={id} {...props} attempt={attempt} item={answered} from={extra} />;
  else if (screen === "round") content = <RoundSummary {...props} level={Number(id)} number={Number(extra)} />;
  else if (screen === "practice") content = <PracticeStart {...props} />;
  else if (screen === "follow-ups") content = <FollowUps {...props} />;
  else if (screen === "stats") content = <Stats {...props} />;
  else if (screen === "past") content = <Past {...props} />;
  else if (screen === "flags") content = <Flags {...props} />;
  else if (screen === "ai" && SERVER) content = <ServerSettings />;

  return (
    <SyncContext value={sync}>
      {notSaved && <p className="banner" role="alert">This browser isn't letting the app save. Your answers will be lost when you close it.</p>}
      {loaded.problem === "unreadable" && <p className="banner" role="alert">Your saved progress couldn't be read, so the app started fresh. A copy of the old data is still stored on this device.</p>}
      {content}
      <IconNames />
    </SyncContext>
  );
}

/** The metal sheet behind a page. */
const Plate = () => <div className="plate" aria-hidden="true" />;

/** The page one level up. Pages directly under Home have none, because their back button would only repeat Home. */
type Up = [name: string, path: string];
const PRACTICE: Up = ["Practice", "/practice"];
const FOLLOW_UPS: Up = ["Follow-ups", "/follow-ups"];
const STATS: Up = ["Stats", "/stats"];

/** The list that an answer was opened from, as its link says: "past", or a level and a round such as "2-1". */
const listOf = (from: string): Up | undefined => (from === "past" ? ["Past answers", "/past"] : /^\d+-\d+$/.test(from) ? ["results", `/round/${from.replace("-", "/")}`] : undefined);

/** One metal key. It has two halves on pages with a level between them and Home. */
const Ways = ({ up }: { up?: Up }) => (
  <div className="ways">
    {up && <a className="icon-button" href={`#${up[1]}`} aria-label={`Back to ${up[0]}`} data-name={`Back to ${up[0]}`}><Icon name="back" /></a>}
    <a className="icon-button" href="#/" aria-label="Home" data-name="Home"><Icon name="home" /></a>
  </div>
);

function Page({ title, eyebrow, up, children }: { title: string; eyebrow?: string; up?: Up; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Code Reading Gym`; }, [title]);
  return (
    <main className="page">
      <Plate />
      <header>
        <Ways up={up} />
        <div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1></div>
        <SyncIcon />
      </header>
      <div className="body">{children}</div>
    </main>
  );
}

/** A question or its feedback. It is wider than the other pages, with icons in place of most words. */
function QuestionPage({ title, eyebrow, up, flags, children }: { title: string; eyebrow: string; up: Up; flags?: { update: Update; item: Item }; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Code Reading Gym`; }, [title]);
  const [flagging, setFlagging] = useState<"no" | "open" | "saved">("no");
  return (
    <main className="page wide">
      <Plate />
      <header>
        <Ways up={up} />
        <div><p className="eyebrow unseen">{eyebrow}</p><h1>{title}</h1></div>
        <SyncIcon />
        {flags && <IconButton icon="flag" label="Flag a problem" aria-pressed={flagging === "open"} onClick={() => setFlagging(flagging === "open" ? "no" : "open")} />}
      </header>
      {flags && flagging === "open" && <FlagForm {...flags} onDone={(saved) => setFlagging(saved ? "saved" : "no")} />}
      {flagging === "saved" && <p className="tip" role="status">Saved to Flagged problems.</p>}
      {children}
    </main>
  );
}

const onAppleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
const onHomeScreen = () => matchMedia("(display-mode: standalone)").matches;

const levelOf = (progress: Progress) => (progress.level !== null && LEVELS.includes(progress.level) ? progress.level : LEVELS[0]!);

/** Where the learner is, such as "Second look, question 3 of 8". Round numbers aren't shown, because rounds don't come in number order. */
const placeOf = ({ items, next }: Round) => (next ? `${lookOf(next)}, question ${items.indexOf(next) + 1} of ${items.length}` : "All done");
const totalOf = (progress: Progress, level: number) => {
  const { done, total } = answeredSoFar(progress, level);
  return `${done} of ${total} questions answered`;
};

function Home({ progress }: ScreenProps) {
  const now = useNow();
  useEffect(() => { document.title = "Code Reading Gym"; }, []);
  const round = currentRound(progress, levelOf(progress))!;
  const missed = mistakes(progress);
  const due = missed.filter((m) => m.dueOn <= now).length;
  const review = reviews(progress, now);
  const nextOn = [missed[0]?.dueOn, review.nextOn].filter((d) => d !== undefined).sort((a, b) => a.getTime() - b.getTime())[0];
  const answered = results(progress);
  return (
    <main className="home">
      <div className="middle">
        <div className="panel">
          <div className="metal">
            <HomeTitle />
            <nav aria-label="Main">
              <a href="#/follow-ups">
                <strong>Follow-ups</strong>
                {due > 0 ? <span>{due} ready</span>
                  : review.ready.length > 0 ? <span>{review.ready.length} to review</span>
                  : <span>{nextOn ? `Next one ${day.format(nextOn)}` : "None yet"}</span>}
              </a>
              <a href="#/practice" className="main-choice">
                <strong>Practice</strong>
                <span>{unfinished(progress) ? "1 answer to rate" : placeOf(round)}</span>
              </a>
              <a href="#/stats">
                <strong>Stats</strong>
                <span>{answered.total > 0 ? `${answered.right} of ${answered.total} correct` : "No answers yet"}</span>
              </a>
            </nav>
          </div>
        </div>
        {onAppleTouch() && !onHomeScreen() && (
          <p className="tip"><strong>Add this to your Home Screen before you start.</strong> Tap Share, then Add to Home Screen. Safari can delete progress after a week without a visit, and the Home Screen app keeps its own progress unless both are syncing.</p>
        )}
      </div>
      <SyncMark />
    </main>
  );
}

function PracticeStart({ progress, update }: ScreenProps) {
  const level = levelOf(progress);
  const round = currentRound(progress, level)!;
  const open = unfinished(progress);
  return (
    <Page title="Practice">
      {open && (
        <section className="card due">
          <h2>Finish rating your last answer</h2>
          <p>{itemOf(open)!.title}</p>
          <button type="button" className="primary" onClick={() => go(`/review/${open.id}`)}>Continue</button>
        </section>
      )}
      <section className="card">
        {LEVELS.length > 1 && (
          <div className="levels" role="group" aria-label="Level">{LEVELS.map((l) => (
            <button key={l} type="button" aria-pressed={l === level} onClick={() => update((p) => ({ ...p, level: l, levelAt: new Date().toISOString() }))}>Level {l}</button>
          ))}</div>
        )}
        <h2>{placeOf(round)}</h2>
        <p className="state">{totalOf(progress, level)}</p>
        <ol className="round">{round.items.map((e) => {
          const done = roundAnswer(progress, e);
          return (
            <li key={e.id} className={e === round.next ? "next" : undefined}>
              <span>{TYPES[e.type]}</span>
              {done ? isRated(done, e) ? <Badge verdict={overall(done)} /> : <span className="state">Needs rating</span>
                : e === round.next ? <span className="state">Next</span> : null}
            </li>
          );
        })}</ol>
        {round.next
          ? <button type="button" className="primary" onClick={() => go(doPath(round.next!))}>{round.next === round.items[0] && !round.items.some((e) => roundAnswer(progress, e)) ? "Start" : "Next question"}</button>
          : <><p>You've answered every level {level} question.</p><button type="button" className="primary" onClick={() => go(`/round/${level}/${round.number}`)}>See your last results</button></>}
      </section>
    </Page>
  );
}

const LABELS = { question: "", deeper: ", go deeper", followUp: ", follow-up", archived: "" };
const eyebrow = (item: Item, review = false) => `${TYPES[item.type]}, level ${item.level}${review ? ", review" : item.part === "followUp" ? LABELS.followUp : LABELS[item.kind]}`;

/** Follow-up questions are titled after the trap the learner fell into, which doesn't fit a review. */
const titleOf = (item: Item, review: boolean) => (review && item.kind === "followUp" ? "Same idea, different code" : item.title);

const Prompt = ({ question, number, id }: { question: Question; number: number | undefined; id?: string }) => (
  <>
    <h2 id={id}>{number && <><span className="number">{number}</span> </>}<Prose>{question.prompt}</Prose></h2>
    {question.input && !question.prompt.includes(`\`${question.input}\``) && <pre className="code">{question.input}</pre>}
  </>
);
const numberOf = (item: Item, index: number) => (item.questions.length > 1 ? index + 1 : undefined);

function Practice({ progress, update, item, asReview }: ScreenProps & { item: Item; asReview: boolean }) {
  const key = draftKey(item);
  const draft = progress.drafts[key] ?? {};
  const thoughts = progress.thoughts?.[key] ?? {};
  const [asking, setAsking] = useState(false);
  const [explaining, setExplaining] = useState<string[]>([]);
  const answers = Object.fromEntries(item.questions.map((q) => [q.id, draft[q.id] ?? emptyAnswer(q.answer)]));
  const [review] = useState(() => wouldBeReview(progress, item, asReview));
  const blank = item.questions.some((q) => isIncomplete(answers[q.id]!));
  const seenBefore = !review && item.changed && item.kind === "question" && progress.attempts.some((a) => itemOf(a)?.snippet === item.snippet);
  const reworded = isBackReworded(progress, item);
  // Another device may answer this question while it is open here.
  const [known] = useState(() => latest(progress, item)?.id);
  const [sent, setSent] = useState(false);
  const newest = latest(progress, item);
  const elsewhere = !sent && newest && newest.id !== known ? newest : undefined;
  const send = () => {
    setSent(true);
    const attempt = submit(item, answers, new Date(), crypto.randomUUID(), thoughts, review);
    update((p) => {
      const { [key]: _sent, ...drafts } = p.drafts;
      const { [key]: _alsoSent, ...otherThoughts } = p.thoughts ?? {};
      return { ...p, drafts, thoughts: otherThoughts, attempts: [...p.attempts, attempt] };
    });
    moveNotes(questionPad(key), feedbackPad(attempt.id));
    swapTo(`/review/${attempt.id}`);
  };
  const change = (id: string, answer: Answer) => {
    setAsking(false);
    update((p) => ({ ...p, drafts: { ...p.drafts, [key]: { ...p.drafts[key], [id]: answer } } }));
  };
  const think = (id: string, text: string) => update((p) => ({ ...p, thoughts: { ...p.thoughts, [key]: { ...p.thoughts?.[key], [id]: text } } }));
  return (
    <QuestionPage title={titleOf(item, review)} eyebrow={eyebrow(item, review)} up={review || isFollowUp(item) ? FOLLOW_UPS : PRACTICE} flags={{ update, item }}>
      <Split item={item} pad={questionPad(key)} answering note={reworded ? "You rated this question unclear, so it has been reworded." : seenBefore ? "You've seen similar code before. Something is different this time." : undefined}>
        {elsewhere && <p className="tip" role="status">You've already answered this question on another device. <a href={`#/review/${elsewhere.id}`}>See that answer</a> or <a href="#/practice">go to the next question</a>.</p>}
        <form onSubmit={(e) => { e.preventDefault(); if (blank && !asking) setAsking(true); else send(); }}>
          <ol className="questions">{item.questions.map((q, i) => {
            const oneLine = isOneLine(q.answer);
            const thought = thoughts[q.id] ?? "";
            const explainShown = thought !== "" || explaining.includes(q.id);
            const thinkButton = q.answer.kind !== "explain" && aiIsOn() && (
              <IconButton icon="think" label="Explain your thinking" aria-expanded={explainShown} disabled={thought !== ""}
                onClick={() => setExplaining(explainShown ? explaining.filter((id) => id !== q.id) : [...explaining, q.id])} />
            );
            const last = i === item.questions.length - 1;
            return (
              <li key={q.id}>
                <Prompt question={q} number={numberOf(item, i)} id={`q-${q.id}`} />
                <div className={oneLine ? "entry one-line" : "entry"}>
                  <AnswerForm answerKey={q.answer} answer={answers[q.id]!} labelledBy={`q-${q.id}`} extra={oneLine && thinkButton} onChange={(a) => change(q.id, a)} />
                  {(last || (!oneLine && thinkButton)) && (
                    <p className="row end">
                      {!oneLine && thinkButton}
                      {last && <IconButton type="submit" icon="check" label={asking ? "Check it anyway" : "Check my answer"} className="primary" />}
                    </p>
                  )}
                </div>
                {explainShown && thinkButton && (
                  <textarea autoCapitalize="none" rows={2} maxLength={MAX_ANSWER} autoFocus={explaining.includes(q.id)} aria-label="Explain your thinking (optional)" placeholder="Explain your thinking (optional)"
                    value={thought} onChange={(e) => { if (!explaining.includes(q.id)) setExplaining([...explaining, q.id]); think(q.id, e.target.value); }} />
                )}
              </li>
            );
          })}</ol>
          {asking && <p className="tip" role="alert">You haven't finished answering, and you can't change your answer after you check it. Press the check button again to check it anyway.</p>}
        </form>
      </Split>
    </QuestionPage>
  );
}

/** While answering in landscape, the styles move the scratch pad under the answer. It stays one element, so turning the device keeps it as it was. */
const Split = ({ item, note, pad, answering, children }: { item: Item; note?: string; pad?: string; answering?: boolean; children: ReactNode }) => (
  <div className={answering ? "split answering" : "split"}>
    <div className="reading">
      <div className="snippet">
        {note && <p className="tip">{note}</p>}
        {item.intro && <p className="intro"><Prose>{item.intro}</Prose></p>}
        <CodePanel item={item} />
      </div>
      {pad && <ScratchPad key={pad} pad={pad} />}
    </div>
    <div className="answers">{children}</div>
  </div>
);

function Review({ progress, update, attempt, item, from }: ScreenProps & { attempt: Attempt; item: Item; from: string }) {
  const now = useNow();
  const [hadNotes] = useState(() => hasInk(readNotes(feedbackPad(attempt.id))));
  const [askingAbout, setAskingAbout] = useState<string>();
  const rated = isRated(attempt, item);
  const newest = progress.attempts.at(-1)?.id === attempt.id;
  const rate = (questionId: string, verdict: Verdict) => update((p) => ({
    ...p,
    attempts: p.attempts.map((a) => (a.id === attempt.id
      ? { ...a, ratings: { ...a.ratings, [questionId]: { verdict, by: "self", at: new Date().toISOString() } } } : a)),
  }));
  const keepReply = (questionId: string, reply: AiReply) => update((p) => ({
    ...p,
    attempts: p.attempts.map((a) => (a.id === attempt.id ? {
      ...a, ai: { ...a.ai, [questionId]: reply },
      // Keep the learner's own rating if they gave one while the AI was answering.
      ratings: { ...a.ratings, [questionId]: a.ratings[questionId] ?? { verdict: reply.verdict, by: "ai", at: new Date().toISOString() } },
    } : a)),
  }));
  const ai = useAi(item, attempt, keepReply);
  const askAbout = async (q: Question, ask: string) => {
    const earlier = attempt.asked?.[q.id]?.slice(-MAX_EARLIER) ?? [];
    const reply = await askAboutCode({ ...describe(item, attempt, q), verdict: attempt.ratings[q.id]!.verdict, thinking: attempt.thinking?.[q.id] ?? "", ask, earlier });
    update((p) => ({
      ...p,
      attempts: p.attempts.map((a) => (a.id === attempt.id ? { ...a, asked: { ...a.asked, [q.id]: [...(a.asked?.[q.id] ?? []), { ask, reply }] } } : a)),
    }));
  };
  const isReview = reviewIds(progress).has(attempt.id);
  const list = mistakes(progress);
  const mistake = item.kind === "deeper" && !isReview ? undefined : list.find((m) => m.snippet === item.snippet);
  const deeper = item.kind === "question" && !isReview ? findItem(item.id, "deeper") : undefined;
  const question = item.kind === "deeper" ? findItem(item.id, "main")! : item;
  const finished = newest && !isReview ? finishedRound(progress, question) : undefined;
  const nextDue = list.find((m) => m.dueOn <= now);
  const { ready: [nextReview], next: anyReview } = reviews(progress, now);
  const next = currentRound(progress, item.level)?.next;
  const left = item.questions.filter((q) => !attempt.ratings[q.id]).length;
  const onward: [label: string, path: string] = finished ? ["See your results", `/round/${item.level}/${finished}`]
    : (isReview || isFollowUp(item)) && nextDue ? ["Next follow-up", doPath(nextDue.followUp)]
    : (isReview || isFollowUp(item)) && nextReview ? ["Next review", reviewPath(nextReview.item)]
    : next ? ["Next question", doPath(next)]
    : ["Back to Practice", "/practice"];
  // Only the oldest exercises have several questions about one piece of code. Each of those has its own button to ask about it.
  const alone = item.questions.length === 1 ? item.questions[0] : undefined;
  const askButton = (q: Question) => attempt.ratings[q.id] && aiIsOn() && (
    <IconButton icon="ask" label={attempt.asked?.[q.id]?.length ? "Ask something else" : "Ask about this"} className="filled" aria-expanded={askingAbout === q.id}
      onClick={() => setAskingAbout(askingAbout === q.id ? undefined : q.id)} />
  );
  const askBox = (q: Question) => attempt.ratings[q.id] && (
    <AskBox asked={attempt.asked?.[q.id] ?? []} open={askingAbout === q.id} onAsk={(text) => askAbout(q, text)} onClose={() => setAskingAbout(undefined)} />
  );
  return (
    <QuestionPage title={titleOf(item, isReview)} eyebrow={eyebrow(item, isReview)} up={listOf(from) ?? (isReview || isFollowUp(item) ? FOLLOW_UPS : PRACTICE)}>
      <Split item={item} pad={hadNotes ? feedbackPad(attempt.id) : undefined}>
        <ol className="questions">{item.questions.map((q, i) => (
          <li key={q.id}>
            <Prompt question={q} number={numberOf(item, i)} />
            {attempt.ratings[q.id] && <span className="unseen"><Badge verdict={attempt.ratings[q.id]!.verdict} /></span>}
            <Feedback question={q} answer={attempt.answers[q.id] ?? emptyAnswer(q.answer)} rating={attempt.ratings[q.id]} ai={ai.stateOf(q.id)} onRate={(v) => rate(q.id, v)} />
            {attempt.thinking?.[q.id] && <Thinking text={attempt.thinking[q.id]!} ai={ai.stateOf(q.id)} />}
            {!alone && askButton(q)}
            {!alone && askBox(q)}
          </li>
        ))}</ol>
        {item.picture && <section><h2 className="unseen">Picture it</h2><pre className="picture" tabIndex={0}>{item.picture.join("\n")}</pre></section>}
        <section className="takeaway"><h2 className="unseen">Takeaway</h2><span className="title-icon accent" data-name="Takeaway"><Icon name="bulb" /></span><p><Prose>{item.takeaway}</Prose></p></section>
        {alone && askBox(alone)}
        <section className="after" aria-live="polite">
          {!rated ? <p>Rate {left === 1 ? "your answer" : `${left} written answers`} to finish.</p>
            : newest && (mistake && overall(attempt) !== "correct"
              ? <Titled icon="calendar" title="When it comes back">
                  <p className="unseen">{isFollowUp(item) ? "This will come back as a follow-up" : "A follow-up with different code will be ready"} {mistake.dueOn <= now ? "now" : day.format(mistake.dueOn)}.</p>
                  <p aria-hidden="true">{mistake.dueOn <= now ? "Now" : day.format(mistake.dueOn)}</p>
                </Titled>
              : overall(attempt) !== "correct" ? null
              : isReview ? <p>You still have it. It goes to the back of the line for review.</p>
              : isFollowUp(item) && <p>That clears it from your follow-ups.</p>)}
          {rated && item.kind !== "archived" && <RateQuestion progress={progress} update={update} item={item} />}
          <div className="row">
            {alone && askButton(alone)}
            {rated && deeper && isOpen(progress, deeper) && <IconButton icon="deeper" label="Go deeper with this code" className="filled" onClick={() => go(doPath(deeper))} />}
            {rated && isReview && !nextReview && anyReview && <IconButton icon="again" label="Review another now" className="filled" onClick={() => go(reviewPath(anyReview.item))} />}
            <CopyButton icon="copy" label="Copy for chat" text={() => chatText(item, attempt)} />
            {rated && <IconButton icon="next" label={onward[0]} className="primary" onClick={() => go(onward[1])} />}
          </div>
        </section>
      </Split>
    </QuestionPage>
  );
}

const OPINIONS: Record<Choice, { label: string; effect: string }> = {
  good: { label: "Good", effect: "This question stays for good." },
  unclear: { label: "Unclear", effect: "This question stays away until it has been reworded." },
  drop: { label: "Drop", effect: "This question won't come up again." },
};

/** What the learner thinks of the question itself. One tap is enough, and tapping the same button again takes it back. */
function RateQuestion({ progress, update, item }: ScreenProps & { item: Item }) {
  const opinion = opinionOf(progress, item);
  const keep = (choice: Choice | "none", note: string) => update((p) => setOpinion(p, item, choice, note, new Date()));
  return (
    <fieldset className="opinion">
      <legend>Rate this question</legend>
      <div className="row">{(Object.keys(OPINIONS) as Choice[]).map((choice) => (
        <button key={choice} type="button" aria-pressed={opinion?.choice === choice} onClick={() => keep(opinion?.choice === choice ? "none" : choice, opinion?.note ?? "")}>{OPINIONS[choice].label}</button>
      ))}</div>
      <p className="state" role="status">{opinion && OPINIONS[opinion.choice].effect}</p>
      {opinion && <textarea autoCapitalize="none" rows={1} maxLength={MAX_ANSWER} aria-label="Add a note (optional)" placeholder="Add a note (optional)" value={opinion.note} onChange={(e) => keep(opinion.choice, e.target.value)} />}
    </fieldset>
  );
}

const sending = new Set<string>();

/** One question and the learner's answer to it, in the form that the feedback server expects. */
const describe = (item: Item, attempt: Attempt, question: Question) => ({
  item: item.id, part: item.part, question: question.id, answer: describeAnswer(question, attempt.answers[question.id]).slice(0, MAX_ANSWER),
});

/** Sends written answers and explained thinking to the AI as soon as they are submitted, and keeps track of what happened. */
function useAi(item: Item, attempt: Attempt, keep: (questionId: string, reply: AiReply) => void) {
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [, setTick] = useState(0);
  const textOf = (questionId: string) => {
    const answer = attempt.answers[questionId];
    return answer?.kind === "explain" ? answer.text.trim() : attempt.thinking?.[questionId]?.trim() ?? "";
  };
  const ask = async (questionId: string) => {
    const key = `${attempt.id}/${questionId}`;
    const question = item.questions.find((q) => q.id === questionId)!;
    const text = textOf(questionId);
    if (sending.has(key) || text === "") return;
    if (text.length > MAX_ANSWER) {
      setProblems((p) => ({ ...p, [questionId]: "This is too long for the AI to check." }));
      return;
    }
    sending.add(key);
    setProblems(({ [questionId]: _old, ...rest }) => rest);
    setTick((n) => n + 1);
    try {
      const asked = describe(item, attempt, question);
      keep(questionId, question.answer.kind === "explain" ? await askForFeedback(asked)
        : await askAboutThinking({ ...asked, verdict: attempt.ratings[questionId]!.verdict, thinking: text }));
    } catch (error) {
      setProblems((p) => ({ ...p, [questionId]: (error as Error).message }));
    } finally {
      sending.delete(key);
      setTick((n) => n + 1);
    }
  };
  useEffect(() => {
    if (!aiIsOn()) return;
    for (const q of item.questions) {
      if (q.answer.kind === "explain" ? !attempt.ratings[q.id] : !attempt.ai?.[q.id]) void ask(q.id);
    }
    // Only when the screen opens. Later tries come from the button.
  }, []);
  const stateOf = (questionId: string): AiState => {
    if (sending.has(`${attempt.id}/${questionId}`)) return { waiting: true };
    const reply = attempt.ai?.[questionId];
    if (reply) return { reply };
    const canAsk = aiIsOn() && textOf(questionId) !== "";
    return { problem: problems[questionId], onAsk: canAsk ? () => void ask(questionId) : undefined };
  };
  return { stateOf };
}

function ServerSettings() {
  const { syncNow } = useSyncStatus();
  const [passcode, setPasscode] = useState(readPasscode);
  const [, setTick] = useState(0);
  const on = readPasscode() !== "";
  const keep = (value: string) => { savePasscode(value); setPasscode(value); setTick((n) => n + 1); syncNow(); };
  return (
    <Page title="Sync and AI feedback">
      <SyncLine />
      <p>{on ? `Sync is on. AI feedback is ${aiIsOn() ? "on" : "off for your passcode"}.` : "Sync and AI feedback are off. Enter the same passcode on each of your devices to share your progress between them."}</p>
      <ul className="facts">
        <li><strong>Sync</strong> saves your answers, ratings and flags on this app's private server. Unfinished answers and scratch pad notes stay on this device.</li>
        <li><strong>AI feedback</strong> checks sentence answers, responds to your thinking on other questions, and answers questions about the code. What you write is sent to Google's Gemini, together with your answer, so don't put personal details in it.</li>
      </ul>
      <form className="settings" onSubmit={(e) => { e.preventDefault(); keep(passcode.trim()); }}>
        <label>Passcode<input type="password" autoComplete="off" value={passcode} onChange={(e) => setPasscode(e.target.value)} /></label>
        <button type="submit" className="primary" disabled={passcode.trim() === ""}>{on ? "Save passcode" : "Turn on"}</button>
        {on && <button type="button" onClick={() => keep("")}>Turn off</button>}
      </form>
    </Page>
  );
}

function CopyButton({ label, text, icon }: { label: string; text: () => string; icon?: IconName }) {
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
      {icon ? <IconButton icon={state === "copied" ? "check" : icon} label={state === "copied" ? "Copied" : label} className="filled" onClick={copy} />
        : <button type="button" onClick={copy}>{state === "copied" ? "Copied" : label}</button>}
      {state === "failed" && <label className="manual-copy">Copying didn't work here. Select this text and copy it:<textarea readOnly rows={6} value={text()} onFocus={(e) => e.target.select()} /></label>}
    </>
  );
}

function FlagForm({ update, item, onDone }: { update: Update; item: Item; onDone: (saved: boolean) => void }) {
  const [note, setNote] = useState("");
  const keep = () => {
    update((p) => ({ ...p, flags: [...p.flags, { id: crypto.randomUUID(), exerciseId: item.id, part: item.part, note: note.trim(), at: new Date().toISOString() }] }));
    onDone(true);
  };
  const label = "What's wrong or confusing?";
  return (
    <div className="flag">
      <textarea autoCapitalize="none" rows={2} autoFocus aria-label={label} placeholder={label} value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="row end">
        <IconButton icon="cross" label="Cancel" onClick={() => onDone(false)} />
        <IconButton icon="check" label="Save flag" className="primary" onClick={keep} />
      </p>
    </div>
  );
}

function RoundSummary({ progress, update, level, number }: ScreenProps & { level: number; number: number }) {
  const items = rounds(level)[number - 1];
  if (!items) return <Page title="Results not found"><p>Go back to the start to continue.</p></Page>;
  const results = items.map((item) => ({ item, attempt: roundAnswer(progress, item) }));
  const right = results.filter((r) => r.attempt && isRated(r.attempt, r.item) && overall(r.attempt) === "correct").length;
  const ready = right * 4 >= items.length * 3;
  const following = currentRound(progress, level);
  const look = following?.next && lookOf(following.next);
  const upNext = !look ? `There is nothing above level ${level} yet.`
    : isAllNew(progress, following.items) ? "Next comes new code."
    : look !== "New code" ? `Next comes a ${look.toLowerCase()}: different questions about code you've seen, some of it changed.`
    : "Next come the questions you have left.";
  const higher = LEVELS.find((l) => l > level);
  const moveTo = (l: number) => { update((p) => ({ ...p, level: l, levelAt: new Date().toISOString() })); go("/practice"); };
  return (
    <Page title={`${right} of ${items.length} correct`} eyebrow={lookOf(items[0]!)}>
      <ol className="round">{results.map(({ item, attempt }) => (
        <li key={item.id}>
          {attempt ? <a href={`#/review/${attempt.id}/${level}-${number}`}>{TYPES[item.type]}</a> : <span>{TYPES[item.type]}</span>}
          {attempt && isRated(attempt, item) ? <Badge verdict={overall(attempt)} /> : <span className="state">Not finished</span>}
        </li>
      ))}</ol>
      {higher === undefined
        ? <p>{totalOf(progress, level)}. {upNext} Follow-ups for anything you missed come back from the next day.</p>
        : <><p>{ready ? `You look ready for level ${higher}.` : `Consider staying at level ${level} until your follow-ups are clear.`}</p>
          <p className="actions">
            <button type="button" className={ready ? "primary" : undefined} onClick={() => moveTo(higher)}>Move up to level {higher}</button>
            <button type="button" className={ready ? undefined : "primary"} onClick={() => moveTo(level)}>Stay at level {level}</button>
          </p></>}
      {higher === undefined && <button type="button" className="primary" onClick={() => go("/practice")}>Back to Practice</button>}
    </Page>
  );
}

const FORMS = { question: "practice question", deeper: "go deeper", followUp: "different code", archived: "" };
const reviewLabel = ({ item }: DueReview) => `Review, level ${item.level}, ${FORMS[item.kind]}`;

function FollowUps({ progress }: ScreenProps) {
  const now = useNow();
  const list = mistakes(progress);
  const { ready, next, nextOn } = reviews(progress, now);
  return (
    <Page title="Follow-ups">
      {ready.length > 0 && (
        <><p>No follow-ups are due, so here is something from a while ago to review.</p>
        <ul className="list">{ready.map((review) => (
          <li key={review.snippet}>
            <div><strong>{findSnippet(review.snippet)!.title}</strong><span>{reviewLabel(review)}</span></div>
            <button type="button" onClick={() => go(reviewPath(review.item))}>Try review</button>
          </li>
        ))}</ul></>
      )}
      {list.length === 0 ? ready.length === 0 && (
        <p>Nothing here today. When you miss a question, a follow-up on different code appears here the next day. When you get one right, it comes back for review after {REVIEW_AFTER_DAYS} days.</p>
      ) : (
        <><p>Different code, same trap as something you missed.</p>
        <ul className="list">{list.map(({ snippet, followUp, dueOn }) => (
          <li key={snippet}>
            <div><strong>{findSnippet(snippet)!.title}</strong><span>Level {followUp.level}</span></div>
            {dueOn <= now ? <button type="button" onClick={() => go(doPath(followUp))}>Try follow-up</button> : <span className="state">Ready {day.format(dueOn)}</span>}
          </li>
        ))}</ul></>
      )}
      {ready.length === 0 && next && (
        <section className="review-now">
          {nextOn && !list.some((m) => m.dueOn <= now) && <p className="state">Next review {day.format(nextOn)}</p>}
          <button type="button" onClick={() => go(reviewPath(next.item))}>Review one now</button>
        </section>
      )}
    </Page>
  );
}

function Stats({ progress }: ScreenProps) {
  const { right, total, types } = results(progress);
  return (
    <Page title="Stats">
      {total === 0 ? <p>Your results appear here after your first answer.</p> : (
        <>
          <p className="score"><strong>{right} of {total}</strong> correct so far</p>
          <ul className="bars">{types.map((t) => (
            <li key={t.type}>
              <span>{TYPES[t.type]}</span><span>{t.right} of {t.total}</span>
              <div aria-hidden="true"><div style={{ width: `${(t.right / t.total) * 100}%` }} /></div>
            </li>
          ))}</ul>
          <p className="state">Each practice question counts once. Follow-ups, reviews and “Go deeper” questions aren't counted.</p>
        </>
      )}
      <nav aria-label="More">
        <a href="#/past">Past answers <span>{progress.attempts.length}</span></a>
        <a href="#/flags">Flagged problems <span>{progress.flags.length}</span></a>
      </nav>
    </Page>
  );
}

function Past({ progress }: ScreenProps) {
  const reviewed = reviewIds(progress);
  return (
    <Page title="Past answers" up={STATS}>
      {progress.attempts.length === 0 ? <p>Your answers are kept here with their feedback.</p> : (
        <ul className="list">{progress.attempts.toReversed().map((a) => {
          const item = itemOf(a);
          const opinion = item && opinionOf(progress, item);
          return item && (
            <li key={a.id}>
              <div><a href={`#/review/${a.id}/past`}>{titleOf(item, reviewed.has(a.id))}</a><span>{eyebrow(item, reviewed.has(a.id))}, {day.format(new Date(a.submittedAt))}{opinion && `, rated ${OPINIONS[opinion.choice].label}`}</span></div>
              {isRated(a, item) ? <Badge verdict={overall(a)} /> : <span className="state">Needs rating</span>}
            </li>
          );
        })}</ul>
      )}
    </Page>
  );
}

function Flags({ progress, update }: ScreenProps) {
  return (
    <Page title="Flagged problems" up={STATS}>
      {progress.flags.length === 0 ? <p>Tap the flag at the top of a question to note something wrong before you answer. After you answer, rate the question instead.</p> : (
        <>
          <p>Copy these and paste them into your Claude project to have them fixed. Fixed problems disappear from this list by themselves.</p>
          <ul className="list">{progress.flags.map((f) => (
            <li key={f.id}>
              <div><strong>{findItem(f.exerciseId, f.part)?.title ?? f.exerciseId}</strong><span>{f.note || "No note"}</span></div>
              <button type="button" className="quiet" onClick={() => update((p) => removeFlags(p, (x) => x.id === f.id))}>Remove</button>
            </li>
          ))}</ul>
          <CopyButton label="Copy all" text={() => flagsText(progress.flags)} />
        </>
      )}
    </Page>
  );
}
