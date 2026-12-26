import { useState } from "react";
import { Prose } from "./Code";
import type { Question } from "./content";
import { type AiReply, type Exchange, MAX_ANSWER } from "./feedback";
import { type Answer, caseIsRight, filledRows, mark, traceRowIsRight, type Verdict } from "./marking";
import type { Rating } from "./progress";

export const VERDICT_TEXT: Record<Verdict, string> = { correct: "Correct", partly: "Partly correct", missed: "Missed" };
const CHOICES: [Verdict, string][] = [["correct", "Correct"], ["partly", "Partly"], ["missed", "Missed it"]];

export const Badge = ({ verdict }: { verdict: Verdict }) => <span className={`badge ${verdict}`}>{VERDICT_TEXT[verdict]}</span>;

function Trace({ columns, rows, marks }: { columns: string[]; rows: string[][]; marks?: string[][] }) {
  return (
    <table className="trace-shown">
      <thead><tr>{columns.map((c) => <th key={c} scope="col"><code>{c}</code></th>)}{marks && <th scope="col">Matches</th>}</tr></thead>
      <tbody>{rows.map((row, i) => (
        <tr key={i}>{row.map((cell, j) => <td key={j}><code>{cell || " "}</code></td>)}
          {marks && <td>{traceRowIsRight(marks[i], row) ? "yes" : "no"}</td>}</tr>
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
    const parts = right
      ? [["", reply.right], ["Worth knowing", reply.fix], ["Example", reply.counterexample]] as const
      : [["What you got right", reply.right], ["What to fix", reply.fix.trim() || NO_FIX], ["Try this example", reply.counterexample]] as const;
    return (
      <section className="ai">
        <h3>{aboutThinking ? THINKING_TEXT[reply.verdict] : right ? "The AI found nothing to fix." : "AI feedback"}</h3>
        {parts.map(([title, text]) => text.trim() && <div key={title}>{title && <h4>{title}</h4>}<p><Prose>{text}</Prose></p></div>)}
      </section>
    );
  }
  if (!onAsk && !problem) return null;
  return <div className="ai-ask">{problem && <p className="note" role="status">{problem}{!aboutThinking && " You can rate it yourself below."}</p>}{onAsk && <button type="button" onClick={onAsk}>{problem ? "Try the AI again" : "Ask the AI"}</button>}</div>;
}

/** How the learner got an answer that the app marked, and what the AI says about it. */
export const Thinking = ({ text, ai }: { text: string; ai: AiState }) => (
  <div className="feedback"><h4>Your thinking</h4><Mine text={text} /><AiFeedback {...ai} aboutThinking /></div>
);

/** Questions about the code after the feedback. `onAsk` is missing while AI feedback is off. */
export function AskBox({ asked, onAsk }: { asked: Exchange[]; onAsk?: (text: string) => Promise<void> }) {
  const [text, setText] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState("");
  if (!onAsk && asked.length === 0) return null;
  const send = async () => {
    const ask = text?.trim();
    if (!ask || waiting) return;
    setWaiting(true);
    setProblem("");
    try {
      await onAsk!(ask);
      setText(null);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setWaiting(false);
    }
  };
  return (
    <div className="ask">
      {asked.map((e, i) => <div key={i} className="feedback"><h4>You asked</h4><Mine text={e.ask} /><section className="ai"><h3>AI answer</h3><p><Prose>{e.reply}</Prose></p></section></div>)}
      {onAsk && (text === null
        ? <button type="button" onClick={() => setText("")}>{asked.length ? "Ask something else" : "Ask about this"}</button>
        : (
          <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <label>What do you want to know about this code?<textarea rows={2} autoFocus maxLength={MAX_ANSWER} readOnly={waiting} value={text} onChange={(e) => setText(e.target.value)} /></label>
            {problem && <p className="note" role="alert">{problem}</p>}
            {waiting ? <p className="note" role="status">The AI is thinking…</p>
              : <p className="actions"><button type="submit" className="primary" disabled={text.trim() === ""}>Ask the AI</button><button type="button" className="quiet" onClick={() => { setText(null); setProblem(""); }}>Cancel</button></p>}
          </form>
        ))}
    </div>
  );
}

interface Props { question: Question; answer: Answer; rating: Rating | undefined; ai: AiState; onRate: (verdict: Verdict) => void }

export function Feedback({ question, answer, rating, ai, onRate }: Props) {
  const key = question.answer;
  if (key.kind === "explain" && answer.kind === "explain") {
    return (
      <div className="feedback">
        <h4>Your answer</h4>
        <Mine text={answer.text} code={key.code} />
        <AiFeedback {...ai} />
        <h4>Model answer</h4>
        <p><Prose>{key.model}</Prose></p>
        {!ai.reply && !ai.waiting && (
          <>
            <h4>Check your wording</h4>
            <ul className="look-for">{key.lookFor.map((q, i) => <li key={i}><label><input type="checkbox" /> <span><Prose>{q}</Prose></span></label></li>)}</ul>
            <h4>Did you read it one of these ways?</h4>
            <ul className="slips">{key.slips.map((s, i) => <li key={i}><q><Prose>{s.says}</Prose></q> <Prose>{s.why}</Prose></li>)}</ul>
          </>
        )}
        <fieldset className="rate">
          <legend>{ai.reply ? "Disagree with the AI? Change the rating." : "How did your answer compare?"}</legend>
          <div>{CHOICES.map(([verdict, label]) => (
            <button key={verdict} type="button" className={verdict} aria-pressed={rating?.verdict === verdict} onClick={() => onRate(verdict)}>{label}</button>
          ))}</div>
        </fieldset>
      </div>
    );
  }
  const { note } = mark(key, answer);
  if (key.kind === "cases" && answer.kind === "cases") {
    return (
      <ul className="feedback case-results">
        {key.rows.map((row, i) => {
          const entered = answer.rows[i];
          const right = caseIsRight(row, entered);
          return (
            <li key={i} className={right ? "right" : "wrong"}>
              <code>{row.input}</code>
              <p className="result"><strong>{right ? "Correct:" : "Missed."}</strong> {!right && "The answer is "}{row.throws ? <>an error, <code>{row.throws}</code></> : <code>{row.expected}</code>}
                {!right && <span className="entered">You answered {entered?.error ? "error" : entered?.text.trim() ? <code>{entered.text}</code> : "nothing"}</span>}</p>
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
        {!right && <><h4>Your table</h4>{mine.length ? <Trace columns={key.columns} rows={mine} marks={key.rows} /> : <Mine text="" />}</>}
        {note && <p className="note"><Prose>{note}</Prose></p>}
        <h4>{right ? "Your table is right" : "Correct table"}</h4>
        <Trace columns={key.columns} rows={key.rows} />
        <p><Prose>{question.explanation ?? ""}</Prose></p>
      </div>
    );
  }
  if (key.kind === "value" && answer.kind === "value") {
    return (
      <div className="feedback">
        {rating?.verdict !== "correct" && <><h4>Your answer</h4>{answer.error ? <p className="mine">It causes an error.</p> : answer.text.trim() ? <pre className="shown">{answer.text}</pre> : <Mine text="" />}</>}
        {note && <p className="note"><Prose>{note}</Prose></p>}
        <h4>Correct answer</h4>
        <pre className="shown">{key.throws ? `Error: ${key.throws}` : key.expected}</pre>
        <p><Prose>{question.explanation ?? ""}</Prose></p>
      </div>
    );
  }
  if (key.kind === "output" && answer.kind === "output") {
    return (
      <div className="feedback">
        {rating?.verdict !== "correct" && <><h4>Your answer</h4>{answer.text.trim() ? <pre className="shown">{answer.text}</pre> : <Mine text="" />}</>}
        {note && <p className="note"><Prose>{note}</Prose></p>}
        <h4>Correct answer</h4>
        <pre className="shown">{key.expected}</pre>
        <p><Prose>{question.explanation ?? ""}</Prose></p>
      </div>
    );
  }
  return null;
}
