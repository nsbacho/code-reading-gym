import { type KeyboardEvent, useRef } from "react";
import { type Edit, indent, newLine, outdent } from "./indent";
import { IconButton } from "./Icon";
import { plain } from "./plain";

interface Props { value: string; labelledBy: string; onChange: (text: string) => void }

/** A box for writing code. Tab indents, Shift and Tab moves back, and Enter keeps the indent. */
export function CodeBox({ value, labelledBy, onChange }: Props) {
  const box = useRef<HTMLTextAreaElement>(null);
  const leaving = useRef(false);
  const apply = (change: (value: string, start: number, end: number) => Edit) => {
    const el = box.current!;
    const { from, to, text, start, end } = change(el.value, el.selectionStart, el.selectionEnd);
    el.focus();
    if (el.value.slice(from, to) !== text) {
      el.setSelectionRange(from, to);
      // This old command is the only way to keep the browser's own undo working.
      if (!document.execCommand(text ? "insertText" : "delete", false, text)) {
        el.setRangeText(text, from, to);
        onChange(el.value);
      }
    }
    el.setSelectionRange(start, end);
  };
  const press = (e: KeyboardEvent) => {
    if (e.key === "Escape") { leaving.current = true; return; }
    const plainKey = !e.ctrlKey && !e.metaKey && !e.altKey && !e.nativeEvent.isComposing;
    if (e.key === "Tab" && plainKey && !leaving.current) {
      e.preventDefault();
      apply(e.shiftKey ? outdent : indent);
    } else if (e.key === "Enter" && plainKey && !e.shiftKey) {
      e.preventDefault();
      apply(newLine);
    }
    if (e.key !== "Shift") leaving.current = false;
  };
  // Keeps the on-screen keyboard open when a button is tapped.
  const stay = { onPointerDown: (e: { preventDefault: () => void }) => e.preventDefault() };
  return (
    <div className="code-box">
      <textarea {...plain} ref={box} className="mono" rows={8} wrap="off" aria-labelledby={labelledBy} aria-describedby="code-box-help"
        value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={press} onBlur={() => { leaving.current = false; }} />
      <p className="tools">
        <IconButton icon="indent" label="Indent" {...stay} onClick={() => apply(indent)} />
        <IconButton icon="outdent" label="Outdent" {...stay} onClick={() => apply(outdent)} />
        <span id="code-box-help" className="unseen">Tab adds 4 spaces. To leave the box, press Esc, then Tab.</span>
      </p>
    </div>
  );
}
