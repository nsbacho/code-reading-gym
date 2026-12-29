/**
 * Counts how many pages of the app come before this one in the browser's history, so that Back never leaves the app.
 * The count is kept with each history entry, which survives a reload.
 */
const saved = (): number | undefined => history.state?.step;
const mark = (value: number) => history.replaceState({ step: value }, "");

let step = saved() ?? 0;
mark(step);
addEventListener("hashchange", () => {
  // An entry without a count is a page that was just opened. One with a count was reached with back or forward.
  step = saved() ?? step + 1;
  mark(step);
});

/** Opens a page in place of this one, so that Back skips this one. */
export function swapTo(path: string) {
  history.replaceState({ step }, "", `#${path}`);
  dispatchEvent(new Event("hashchange"));
}

/** Returns to the previous page, or goes home if the app was opened on this one. */
export const goBack = () => { if (step > 0) history.back(); else swapTo("/"); };
