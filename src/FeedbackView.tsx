import { useState } from "react";
import { Prose } from "./Code";
import type { Question } from "./content";
import { type AiReply, type Exchange, MAX_ANSWER } from "./feedback";
import { Icon, IconButton, type IconName, Titled } from "./Icon";
import { addsCapital, type Answer, CAPITAL_NOTE, caseIsRight, filledRows, mark, traceRowIsRight, type Verdict } from "./marking";
import type { Rating } from "./progress";

export const VERDICT_TEXT: Record<Verdict, string> = { correct: "Correct", partly: "Partly correct", missed: "Missed" };
const CHOICES: [Verdict, string][] = [["correct", "Correct"], ["partly", "Partly"], ["missed", "Missed it"]];

const VERDICT_ICON: Record<Verdict, IconName> = { correct: "check", partly: "partly", missed: "cross" };

export const Badge = ({ verdict }: { verdict: Verdict }) => <span className={`badge ${verdict}`}>{VERDICT_TEXT[verdict]}</span>;

function Trace({ columns, rows, marks }: { columns: string[]; rows: string[][]; marks?: string[][] }) {
  return (
    <table className="trace-shown">
      <thead><tr>{columns.map((c) => <th key={c} scope="col"><code>{c}</code></th>)}{marks && <th scope="col"><span className="unseen">Matches</span></th>}</tr></thead>
      <tbody>{rows.map((row, i) => (
        <tr key={i}>{row.map((cell, j) => <td key={j}><code>{cell || " "}</code></td>)}
          {marks && <td className={traceRowIsRight(marks[i], row) ? "correct" : "missed"}><Icon name={traceRowIsRight(marks[i], row) ? "check" : "cross"} /><span className="unseen">{traceRowIsRight(marks[i], row) ? "yes" : "no"}</span></td>}</tr>
      ))}</tbody>
    </table>
  );
}

export const Mine = ({ text, code }: { text: string; code?: boolean }) => text.trim() ? <p className={code ? "mine mono" : "mine"}>{text}</p> : <p className="mine none">You left this blank.</p>;

export interface AiState { waiting?: boolean; reply?: AiReply; problem?: string; onAsk?: () => void }

const THINKING_TEXT: Record<Verdict, string> = {
  correct: "Your thinking fits the code.", partly: "Your thinking is partly right.", missed: "Your thinking doesn't fit the code.",
};

const NO_FIX = "The AI didn't say what was missing. Compare your answer with the correct one, or ask about it below.";

function AiFeedback({ waiting, reply, problem, onAsk, aboutThinking }: AiState & { aboutThinking?: boolean }) {
  if (waiting) return <p className="note" role="status">The AI is reading {aboutThinking ? "your thinking" : "your answer"}…</p>;
  if (reply) {
    const right = reply.verdict === "correct";
    // "What you got right" suggests that something else was wrong, so a correct answer doesn't get these titles.
    const parts = (right
      ? [["check", "What the AI noticed", reply.right], ["bulb", "Worth knowing", reply.fix], ["code", "Example", reply.counterexample]]
      : [["check", "What you got right", reply.right], ["pen", "What to fix", reply.fix.trim() || NO_FIX], ["code", "Try this example", reply.counterexample]]) as [IconName, string, string][];
    const heading = aboutThinking ? THINKING_TEXT[reply.verdict] : right ? "The AI found nothing to fix." : "";
    return (
      <section className="ai">
        {heading ? <h3><span className="title-icon" data-name="AI feedback"><Icon name="ai" /></span>{heading}</h3> : <h3 className="unseen">AI feedback</h3>}
        {parts.filter(([, , text]) => text.trim()).map(([icon, title, text], i) => (
          <Titled key={title} icon={i === 0 && !heading ? "ai" : icon} title={title} tone={i === 0 && !heading ? "accent" : undefined}><p><Prose>{text}</Prose></p></Titled>
        ))}
      </section>
    );
  }
  if (!onAsk && !problem) return null;
  return <div className="ai-ask">{problem && <p className="note" role="status">{problem}{!aboutThinking && " You can rate it yourself below."}</p>}{onAsk && <IconButton icon={problem ? "again" : "ai"} label={problem ? "Try the AI again" : "Ask the AI"} className="filled" onClick={onAsk} />}</div>;
}

/** How the learner got an answer that the app marked, and what the AI says about it. */
export const Thinking = ({ text, ai }: { text: string; ai: AiState }) => (
  <div className="feedback"><Titled icon="think" title="Your thinking"><Mine text={text} /></Titled><AiFeedback {...ai} aboutThinking /></div>
);

/** Questions about the code after the feedback. A button elsewhere on the page opens the box for a new one. */
export function AskBox({ asked, open, onAsk, onClose }: { asked: Exchange[]; open: boolean; onAsk: (text: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState("");
  if (!open && asked.length === 0) return null;
  const send = async () => {
    const ask = text.trim();
    if (!ask || waiting) return;
    setWaiting(true);
    setProblem("");
    try {
      await onAsk(ask);
      setText("");
      onClose();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setWaiting(false);
    }
  };
  const label = "What do you want to know about this code?";
  return (
    <div className="ask">
      {asked.map((e, i) => (
        <div key={i} className="feedback">
          <Titled icon="ask" title="You asked"><Mine text={e.ask} /></Titled>
          <Titled icon="ai" title="AI answer" tone="accent"><p className="reply"><Prose>{e.reply}</Prose></p></Titled>
        </div>
      ))}
      {open && (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea autoCapitalize="none" rows={2} autoFocus maxLength={MAX_ANSWER} aria-label={label} placeholder={label} readOnly={waiting} value={text} onChange={(e) => setText(e.target.value)} />
          {problem && <p className="note" role="alert">{problem}</p>}
          {waiting ? <p className="note" role="status">The AI is thinking…</p> : (
            <p className="row end">
              <IconButton icon="cross" label="Cancel" onClick={() => { setText(""); setProblem(""); onClose(); }} />
              <IconButton type="submit" icon="next" label="Ask the AI" className="primary" disabled={text.trim() === ""} />
            </p>
          )}
        </form>
      )}
    </div>
  );
}

interface Props { question: Question; answer: Answer; rating: Rating | undefined; ai: AiState; onRate: (verdict: Verdict) => void }

export function Feedback({ question, answer, rating, ai, onRate }: Props) {
  const key = question.answer;
  if (key.kind === "explain" && answer.kind === "explain") {
    return (
      <div className="feedback">
        <Titled icon="you" title="Your answer"><Mine text={answer.text} code={key.code} /></Titled>
        <AiFeedback {...ai} />
        <Titled icon="check" title="Model answer" tone="correct"><p><Prose>{key.model}</Prose></p></Titled>
        {!ai.reply && !ai.waiting && (
          <>
            <h4>Check your wording</h4>
            <ul className="look-for">{key.lookFor.map((q, i) => <li key={i}><label><input type="checkbox" /> <span><Prose>{q}</Prose></span></label></li>)}</ul>
            <h4>Did you read it one of these ways?</h4>
            <ul className="slips">{key.slips.map((s, i) => <li key={i}><q><Prose>{s.says}</Prose></q> <Prose>{s.why}</Prose></li>)}</ul>
          </>
        )}
        <fieldset className="rate">
          <legend className="unseen">{ai.reply ? "Disagree with the AI? Change the rating." : "How did your answer compare?"}</legend>
          <div>{CHOICES.map(([verdict, label]) => (
            <IconButton key={verdict} icon={VERDICT_ICON[verdict]} label={label} className={verdict} aria-pressed={rating?.verdict === verdict} onClick={() => onRate(verdict)} />
          ))}</div>
        </fieldset>
      </div>
    );
  }
  const marked = mark(key, answer);
  // An answer from before added capitals were forgiven keeps its old result, so it doesn't get the note.
  const note = marked.verdict === "correct" && rating?.verdict !== "correct" ? undefined : marked.note;
  if (key.kind === "cases" && answer.kind === "cases") {
    return (
      <ul className="feedback case-results">
        {key.rows.map((row, i) => {
          const entered = answer.rows[i];
          const right = caseIsRight(row, entered);
          return (
            <li key={i} className={right ? "right" : "wrong"}>
              <code>{row.input}</code>
              <p className="result"><strong data-name={right ? "Correct" : "Missed"}><Icon name={right ? "check" : "cross"} /><span className="unseen">{right ? "Correct:" : "Missed."}</span></strong> {!right && <span className="unseen">The answer is </span>}{row.throws ? <>an error, <code>{row.throws}</code></> : <code>{row.expected}</code>}
                {!right && <span className="entered">You answered {entered?.error ? "error" : entered?.text.trim() ? <code>{entered.text}</code> : "nothing"}</span>}</p>
              {right && row.expected !== undefined && addsCapital(entered!.text, row.expected) && <p className="note">{CAPITAL_NOTE}</p>}
              <p>{row.why}</p>
            </li>
          );
        })}
      </ul>
    );
  }
  if (key.kind === "trace" && answer.kind === "trace") {
    const mine = filledRows(answer.rows);
    const right = rating?.verdict === "correct";
    return (
      <div className="feedback">
        {!right && <Titled icon="cross" title="Your table, missed" tone="missed">{mine.length ? <Trace columns={key.columns} rows={mine} marks={key.rows} /> : <Mine text="" />}</Titled>}
        {note && <p className="note"><Prose>{note}</Prose></p>}
        <Titled icon="check" title={right ? "Your table is right" : "Correct table"} tone="correct"><Trace columns={key.columns} rows={key.rows} /></Titled>
        <p><Prose>{question.explanation ?? ""}</Prose></p>
      </div>
    );
  }
  if (key.kind === "value" && answer.kind === "value") {
    return (
      <div className="feedback">
        {rating?.verdict !== "correct" && <Titled icon={rating ? VERDICT_ICON[rating.verdict] : "you"} title="Your answer" tone={rating?.verdict}>{answer.error ? <p className="mine">It causes an error.</p> : answer.text.trim() ? <pre className="shown">{answer.text}</pre> : <Mine text="" />}</Titled>}
        {note && <p className="note"><Prose>{note}</Prose></p>}
        <Titled icon="check" title="Correct answer" tone="correct"><pre className="shown">{key.throws ? `Error: ${key.throws}` : key.expected}</pre></Titled>
        <p><Prose>{question.explanation ?? ""}</Prose></p>
      </div>
    );
  }
  if (key.kind === "output" && answer.kind === "output") {
    return (
      <div className="feedback">
        {rating?.verdict !== "correct" && <Titled icon={rating ? VERDICT_ICON[rating.verdict] : "you"} title="Your answer" tone={rating?.verdict}>{answer.text.trim() ? <pre className="shown">{answer.text}</pre> : <Mine text="" />}</Titled>}
        {note && <p className="note"><Prose>{note}</Prose></p>}
        <Titled icon="check" title="Correct answer" tone="correct"><pre className="shown">{key.expected}</pre></Titled>
        <p><Prose>{question.explanation ?? ""}</Prose></p>
      </div>
    );
  }
  return null;
}
