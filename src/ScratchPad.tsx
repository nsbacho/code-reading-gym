import { useCallback, useEffect, useRef, useState } from "react";
import { IconButton } from "./Icon";
import { hasInk, readNotes, type Stroke, visible, writeNotes } from "./scratch";

const WIDTH = 1000;
const HEIGHT = 750;
const PEN = 4;
const ERASER = 45;

function draw(ctx: CanvasRenderingContext2D, stroke: Stroke, scale: number, ink: string, fromPoint = 0) {
  if (stroke.tool === "clear") return;
  const { points } = stroke;
  const erasing = stroke.tool === "eraser";
  ctx.globalCompositeOperation = erasing ? "destination-out" : "source-over";
  ctx.strokeStyle = ink;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = Math.max(3, fromPoint * 3); i < points.length; i += 3) {
    ctx.lineWidth = erasing ? ERASER : Math.max(PEN * (0.5 + points[i + 2]! / 100), 1.2 / scale);
    ctx.beginPath();
    ctx.moveTo(points[i - 3]!, points[i - 2]!);
    ctx.lineTo(points[i]!, points[i + 1]!);
    ctx.stroke();
  }
}

/**
 * A box to write in while reading the code. A pencil or a mouse always writes. A finger scrolls the page,
 * unless the learner chooses to draw with it. The pencil opens the pad,
 * and hides it when it is already the chosen tool. Hiding the pad keeps the notes.
 */
export function ScratchPad({ pad }: { pad: string }) {
  const [strokes, setStrokes] = useState(() => readNotes(pad));
  const [shown, setShown] = useState(() => hasInk(strokes));
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [finger, setFinger] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<{ id: number; stroke: Extract<Stroke, { points: number[] }> } | null>(null);
  const latest = useRef(strokes);
  const keep = (next: Stroke[]) => { latest.current = next; setStrokes(next); writeNotes(pad, next); };

  /** Prepares the canvas for drawing in pad units. */
  const brush = () => {
    const el = canvas.current!;
    const scale = el.width / WIDTH;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return { ctx, scale: scale / devicePixelRatio, ink: getComputedStyle(el).color };
  };
  const redraw = useCallback(() => {
    const el = canvas.current;
    if (!el || el.clientWidth === 0) return;
    el.width = Math.round(el.clientWidth * devicePixelRatio);
    el.height = Math.round(el.clientHeight * devicePixelRatio);
    const { ctx, scale, ink } = brush();
    for (const stroke of visible(latest.current)) draw(ctx, stroke, scale, ink);
    if (active.current) draw(ctx, active.current.stroke, scale, ink);
  }, []);

  useEffect(redraw, [strokes, shown]);
  useEffect(() => {
    const el = canvas.current;
    if (!shown || !el) return;
    const size = new ResizeObserver(redraw);
    size.observe(el);
    const colors = matchMedia("(prefers-color-scheme: dark)");
    colors.addEventListener("change", redraw);
    return () => { size.disconnect(); colors.removeEventListener("change", redraw); };
  }, [shown]);
  useEffect(() => {
    // Safari scrolls the page with the pencil too, unless the touch itself is refused. React can't do that, because its listeners are passive.
    const el = canvas.current;
    if (!shown || !el) return;
    const refuse = (e: TouchEvent) => {
      const pencil = [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === "stylus");
      if ((finger || pencil || active.current) && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", refuse, { passive: false });
    el.addEventListener("touchmove", refuse, { passive: false });
    return () => { el.removeEventListener("touchstart", refuse); el.removeEventListener("touchmove", refuse); };
  }, [shown, finger]);

  const add = (e: PointerEvent) => {
    const { points } = active.current!.stroke;
    const box = canvas.current!.getBoundingClientRect();
    const x = Math.round((e.clientX - box.left) / box.width * WIDTH);
    const y = Math.round((e.clientY - box.top) / box.height * HEIGHT);
    const near = points.length > 0 && Math.abs(points.at(-3)! - x) < 2 && Math.abs(points.at(-2)! - y) < 2;
    if (!near) points.push(x, y, Math.round((e.pointerType === "pen" ? e.pressure : 0.5) * 100));
  };
  const start = (e: React.PointerEvent) => {
    if (e.pointerType === "touch" && !finger) return;
    if (active.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    canvas.current!.setPointerCapture(e.pointerId);
    active.current = { id: e.pointerId, stroke: { tool: e.button === 5 ? "eraser" : tool, points: [] } };
    add(e.nativeEvent);
    // A second point in the same place makes a tap leave a dot.
    active.current.stroke.points.push(...active.current.stroke.points);
    const { ctx, scale, ink } = brush();
    draw(ctx, active.current.stroke, scale, ink);
  };
  const move = (e: React.PointerEvent) => {
    if (active.current?.id !== e.pointerId) return;
    const { stroke } = active.current;
    const done = stroke.points.length / 3;
    const steps = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const step of steps.length > 0 ? steps : [e.nativeEvent]) add(step);
    const { ctx, scale, ink } = brush();
    draw(ctx, stroke, scale, ink, done);
  };
  const stop = (e: React.PointerEvent) => {
    if (active.current?.id !== e.pointerId) return;
    const { stroke } = active.current;
    active.current = null;
    keep([...latest.current, stroke]);
  };

  const writing = shown && tool === "pen";
  const pressPencil = () => { setShown(!writing); setTool("pen"); };
  return (
    <section className="scratch" aria-label="Scratch pad">
      <p className="tools">
        <IconButton icon="pen" label={!shown ? "Scratch pad" : writing ? "Hide scratch pad" : "Pen"} className="filled" aria-pressed={writing} onClick={pressPencil} />
        {shown && (
          <>
            <IconButton icon="eraser" label="Eraser" aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")} />
            <IconButton icon="undo" label="Undo" disabled={strokes.length === 0} onClick={() => keep(strokes.slice(0, -1))} />
            <IconButton icon="trash" label="Clear" disabled={!hasInk(strokes)} onClick={() => keep([...strokes, { tool: "clear" }])} />
            <IconButton icon="finger" label="Draw with finger" className="finger" aria-pressed={finger} onClick={() => setFinger(!finger)} />
          </>
        )}
      </p>
      {shown && <canvas ref={canvas} role="img" aria-label="Your notes" className={finger ? "finger-draws" : undefined}
        onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} />}
    </section>
  );
}
