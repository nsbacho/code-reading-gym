import { type ButtonHTMLAttributes, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

const PATHS = {
  home: "M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6",
  flag: "M6 21V4h12l-3 4.5 3 4.500H6",
  synced: "M7 19a4.5 4.5 0 0 1-.6-8.9 6 6 0 0 1 11.500 1A4 4 0 0 1 17.500 19zM9 14.200l2.200 2.200 3.800-4",
  syncing: "M7 19a4.5 4.5 0 0 1-.6-8.9 6 6 0 0 1 11.500 1A4 4 0 0 1 17.500 19zM9 14.500v.1M12 14.500v.1M15 14.500v.1",
  unsynced: "M7 19a4.5 4.5 0 0 1-.6-8.9 6 6 0 0 1 11.500 1A4 4 0 0 1 17.500 19zM12 10v3.500M12 16v.1",
  pad: "M4 20h7M9 15.500l9-11 2.800 2.300-9 11-3.800 1.400zM4 16c0-3 3.500-2 3.500-5S4 8 4 5",
  think: "M8 16a4.500 4.500 0 0 1-1.500-8.700 6 6 0 0 1 11-.8A4.800 4.800 0 0 1 17 16zM7.500 19.500v.1M4 22v.1",
  check: "m4 12.500 5.500 5.500L20 6.500",
  cross: "M5.500 5.500l13 13M18.500 5.500l-13 13",
  partly: "M4 14c2.500-5 5.500-5 8-2s5.500 3 8-2",
  next: "M4 12h15M13 5.500l6.500 6.500-6.500 6.500",
  again: "M20 12a8 8 0 1 1-2.500-5.800L20 8.500M20 4v4.500h-4.500",
  ask: "M4 4h16v12.500h-9L6.500 21v-4.500H4zM9.800 8.700c.2-2.400 4.500-2.300 4.300.1-.1 1.400-2 1.500-2.100 2.900M12 13.900v.1",
  deeper: "M4 4h16M12 8v12M6 14.500l6 6 6-6",
  copy: "M9 9h11v11H9zM15 5V4H4v11h1",
  bulb: "M9 17v-1.800a6.300 6.300 0 1 1 6 0V17zM10 20.500h4",
  calendar: "M4 6h16v14H4zM4 10.500h16M8.500 3.500V7M15.500 3.500V7",
  pen: "m4 20 1.200-5L16 4.200 19.800 8 9 18.800zM13.500 6.700l3.800 3.800",
  eraser: "M9 20 3.500 14.500 14 4l6.500 6.500L11 20zM8.500 9.500l6.500 6.500M9 20h11",
  undo: "M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H8",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  finger: "M9 13V5a1.700 1.700 0 0 1 3.400 0v6l5 1.200a2.300 2.300 0 0 1 1.700 2.600L18.300 21H10l-4.500-6a1.600 1.600 0 0 1 2.500-2z",
  you: "M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4.500 20.500c.5-4.500 3.500-6.500 7.500-6.500s7 2 7.500 6.500",
  ai: "M11 4l1.900 5.600 5.600 1.900-5.600 1.900L11 19l-1.900-5.600-5.600-1.900 5.600-1.900zM19 3v4M17 5h4M19 17v4M17 19h4",
  error: "M12 4 2.800 20h18.400zM12 10v4.500M12 17.200v.1",
  plus: "M12 5v14M5 12h14",
  code: "m8 6-5.500 6L8 18M16 6l5.500 6-5.500 6",
  indent: "M4 5h16M11 10h9M11 14h9M4 19h16M4 9.500l3 2.500-3 2.500",
  outdent: "M4 5h16M11 10h9M11 14h9M4 19h16M7 9.500 4 12l3 2.500",
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;

/** A button that shows only an icon. IconNames shows its label when the learner points at it or holds it. */
export const IconButton = ({ icon, label, className = "", ...rest }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...rest} className={`icon-button ${className}`} aria-label={label} data-name={label}><Icon name={icon} /></button>
);

/** Text with an icon in place of a visible title. Screen readers still get the title. */
export const Titled = ({ icon, title, tone, children }: { icon: IconName; title: string; tone?: string; children: ReactNode }) => (
  <div className="titled">
    <span className={`title-icon ${tone ?? ""}`} data-name={title}><Icon name={icon} /></span>
    <div><h4 className="unseen">{title}</h4>{children}</div>
  </div>
);

const HOLD = 450;
const HOVER = 350;

/** Shows the name of an icon: with a mouse or the keyboard, on pointing at it or reaching it, and with a finger or a pencil, on holding it. */
export function IconNames() {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    let held = false;
    let from = { x: 0, y: 0 };
    const named = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-name]") : null);
    const hide = () => { clearTimeout(timer); setTarget(null); };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      hide();
      const el = named(e);
      if (el) timer = window.setTimeout(() => setTarget(el), HOVER);
    };
    const down = (e: PointerEvent) => {
      hide();
      held = false;
      const el = named(e);
      if (!el || e.pointerType === "mouse") return;
      from = { x: e.clientX, y: e.clientY };
      timer = window.setTimeout(() => { held = true; setTarget(el); }, HOLD);
    };
    // A finger that moves is scrolling.
    const move = (e: PointerEvent) => { if (e.pointerType !== "mouse" && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) hide(); };
    const up = (e: PointerEvent) => { if (e.pointerType !== "mouse") hide(); };
    // Holding an icon to read its name doesn't press it.
    const click = (e: MouseEvent) => { if (held && e.detail > 0) { e.preventDefault(); e.stopPropagation(); } held = false; };
    const menu = (e: Event) => { if (held) e.preventDefault(); };
    const focus = (e: FocusEvent) => { const el = named(e); if (el?.matches(":focus-visible")) setTarget(el); };
    const events = { pointerover: over, pointerdown: down, pointermove: move, pointerup: up, pointercancel: hide, click, contextmenu: menu, focusin: focus, focusout: hide, scroll: hide, hashchange: hide };
    const entries = Object.entries(events) as [string, EventListener][];
    for (const [name, listener] of entries) addEventListener(name, listener, true);
    return () => { clearTimeout(timer); for (const [name, listener] of entries) removeEventListener(name, listener, true); };
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !target?.isConnected) return;
    // The top layer keeps it above an open dialog.
    el.showPopover?.();
    const at = target.getBoundingClientRect();
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, at.left + at.width / 2 - width / 2))}px`;
    el.style.top = `${at.top - height - 8 > 8 ? at.top - height - 8 : at.bottom + 8}px`;
  }, [target]);
  return target && <div key={target.dataset.name} ref={box} popover="manual" className="icon-name" aria-hidden="true">{target.dataset.name}</div>;
}
