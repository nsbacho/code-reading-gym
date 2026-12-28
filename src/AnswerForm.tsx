import type { ReactNode } from "react";
import { CodeBox } from "./CodeBox";
import type { AnswerKey } from "./content";
import { IconButton } from "./Icon";
import type { Answer } from "./marking";
import { plain } from "./plain";

/** `extra` goes inside the answer box, for the kinds of answer that isOneLine names. */
interface Props { answerKey: AnswerKey; answer: Answer; labelledBy: string; extra?: ReactNode; onChange: (answer: Answer) => void }

/** These answers fit in one box, with the check button beside it. */
export const isOneLine = (key: AnswerKey) => key.kind === "value" || key.kind === "output";

export function AnswerForm({ answerKey: key, answer, labelledBy, extra, onChange }: Props) {
  if (key.kind === "cases" && answer.kind === "cases") {
    const set = (i: number, change: Partial<{ text: string; error: boolean }>) =>
      onChange({ kind: "cases", rows: answer.rows.map((r, j) => (j === i ? { ...r, ...change } : r)) });
    return (
      <ul className="cases">
        {key.rows.map((row, i) => {
          const entered = answer.rows[i] ?? { text: "", error: false };
          return (
            <li key={i}>
              <code>{row.input}</code>
              <span className="field">
                <input {...plain} className="mono" aria-label={`Result for ${row.input}`} disabled={entered.error}
                  value={entered.error ? "" : entered.text} placeholder={entered.error ? "causes an error" : ""}
                  onChange={(e) => set(i, { text: e.target.value })} />
                <IconButton icon="error" label={`${row.input} causes an error`} aria-pressed={entered.error} onClick={() => set(i, { error: !entered.error })} />
              </span>
            </li>
          );
        })}
      </ul>
    );
  }
  if (key.kind === "value" && answer.kind === "value") {
    return (
      <span className="field">
        <input {...plain} className="mono" aria-labelledby={labelledBy} disabled={answer.error}
          value={answer.error ? "" : answer.text} placeholder={answer.error ? "causes an error" : ""}
          onChange={(e) => onChange({ ...answer, text: e.target.value })} />
        {key.canError && <IconButton icon="error" label="It causes an error" aria-pressed={answer.error} onClick={() => onChange({ ...answer, error: !answer.error })} />}
        {extra}
      </span>
    );
  }
  if (key.kind === "trace" && answer.kind === "trace") {
    const setCell = (r: number, c: number, value: string) =>
      onChange({ kind: "trace", rows: answer.rows.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? value : cell)) : row)) });
    const add = () => onChange({ kind: "trace", rows: [...answer.rows, key.columns.map(() => "")] });
    return (
      <div className="trace">
        <table>
          <thead><tr>{key.columns.map((c) => <th key={c} scope="col"><code>{c}</code></th>)}<td /></tr></thead>
          <tbody>
            {answer.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}><input {...plain} className="mono" aria-label={`${key.columns[c]}, row ${r + 1}`} value={cell}
                    onChange={(e) => setCell(r, c, e.target.value)} /></td>
                ))}
                <td><IconButton icon="cross" label={`Remove row ${r + 1}`} disabled={answer.rows.length === 1}
                  onClick={() => onChange({ kind: "trace", rows: answer.rows.filter((_, i) => i !== r) })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <IconButton icon="plus" label="Add row" onClick={add} />
      </div>
    );
  }
  if (answer.kind !== "output" && answer.kind !== "explain") return null;
  if (key.kind === "explain" && key.code) {
    return <CodeBox value={answer.text} labelledBy={labelledBy} onChange={(text) => onChange({ kind: "explain", text })} />;
  }
  const code = answer.kind === "output";
  const box = (
    <textarea autoCapitalize="none" {...(code ? plain : {})} className={code ? "mono" : undefined} rows={code ? 1 : 3} aria-labelledby={labelledBy}
      value={answer.text} onChange={(e) => onChange({ kind: answer.kind, text: e.target.value })} />
  );
  return code ? <span className="field">{box}{extra}</span> : box;
}
