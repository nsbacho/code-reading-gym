import { Prose } from "./Code";
import type { Question } from "./content";
import type { AiReply } from "./feedback";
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

const Mine = ({ text }: { text: string }) => text.trim() ? <p className="mine">{text}</p> : <p className="mine none">You left this blank.</p>;

export interface AiState { waiting?: boolean; reply?: AiReply; problem?: string; onAsk?: () => void }

function AiFeedback({ waiting, reply, problem, onAsk }: AiState) {
  if (waiting) return <p className="note" role="status">The AI is reading your answer…</p>;
  if (reply) {
    const parts = [["What you got right", reply.right], ["What to fix", reply.fix], ["Try this example", reply.counterexample]] as const;
    return (
      <section className="ai">
        <h3>AI feedback</h3>
        {parts.map(([title, text]) => text.trim() && <div key={title}><h4>{title}</h4><p><Prose>{text}</Prose></p></div>)}
      </section>
    );
  }
  if (!onAsk && !problem) return null;
  return <div className="ai-ask">{problem && <p className="note" role="status">{problem} You can rate it yourself below.</p>}{onAsk && <button type="button" onClick={onAsk}>{problem ? "Try the AI again" : "Ask the AI"}</button>}</div>;
}

interface Props { question: Question; answer: Answer; rating: Rating | undefined; ai: AiState; onRate: (verdict: Verdict) => void }

export function Feedback({ question, answer, rating, ai, onRate }: Props) {
  const key = question.answer;
  if (key.kind === "explain" && answer.kind === "explain") {
    return (
      <div className="feedback">
        <h4>Your answer</h4>
        <Mine text={answer.text} />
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
