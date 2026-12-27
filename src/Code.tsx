import { useEffect, useRef, useState } from "react";
import type { Item } from "./content";
import { IconButton } from "./Icon";

const TOKEN = /(\/\/.*)|("(?:\\.|[^"\\])*")|\b(public|private|static|class|void|int|double|boolean|new|return|if|else|for|while|true|false|null|this)\b|\b([A-Z]\w*)\b|\b(\d+(?:\.\d+)?)\b/g;
const KINDS = ["comment", "string", "keyword", "type", "number"];

function Line({ text }: { text: string }) {
  const pieces = [];
  let from = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > from) pieces.push(text.slice(from, match.index));
    const kind = KINDS[match.slice(1).findIndex((group) => group !== undefined)];
    pieces.push(<span key={match.index} className={`t-${kind}`}>{match[0]}</span>);
    from = match.index + match[0].length;
  }
  pieces.push(text.slice(from));
  return <span className="line">{pieces}{"\n"}</span>;
}

/** Text with `code` in backticks. */
export const Prose = ({ children }: { children: string }) =>
  children.split("`").map((piece, i) => (i % 2 ? <code key={i}>{piece}</code> : piece));

const Lines = ({ lines, label }: { lines: string[]; label: string }) => (
  <pre className="code" tabIndex={0} aria-label={label}><code>{lines.map((l, i) => <Line key={i} text={l} />)}</code></pre>
);

function Listing({ item }: { item: Item }) {
  return (
    <>
      <Lines lines={item.code} label="Java code" />
      {item.usage && <><p className="code-label">Code that uses it</p><Lines lines={item.usage} label="Code that uses it" /></>}
    </>
  );
}

/** The code for an exercise. Once most of it scrolls away, a button brings it back over the page. */
export function CodePanel({ item }: { item: Item }) {
  const panel = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const look = () => {
      const { top, bottom } = panel.current!.getBoundingClientRect();
      setAway(top < 0 && bottom < innerHeight / 2);
    };
    look();
    addEventListener("scroll", look, { passive: true });
    addEventListener("resize", look);
    return () => { removeEventListener("scroll", look); removeEventListener("resize", look); };
  }, []);
  return (
    <>
      <div className="code-panel" ref={panel}><Listing item={item} /></div>
      {away && <IconButton icon="code" label="Show code" className="show-code" onClick={() => dialog.current!.showModal()} />}
      <dialog ref={dialog} className="code-dialog" aria-label="Code" onClick={(e) => e.target === dialog.current && dialog.current!.close()}>
        <div>
          <IconButton icon="cross" label="Back to the question" onClick={() => dialog.current!.close()} />
          <Listing item={item} />
        </div>
      </dialog>
    </>
  );
}
