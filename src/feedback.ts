import type { PartName } from "./content";
import type { Verdict } from "./marking";

/** What the app sends to the feedback server. The server looks up the question itself. */
export interface FeedbackRequest { item: string; part: PartName; question: string; answer: string }

/** The fixed form that the AI fills in. An empty text means there is nothing to say. */
export interface AiReply { verdict: Verdict; right: string; fix: string; counterexample: string }

export const MAX_ANSWER = 1500;

export function isAiReply(value: unknown): value is AiReply {
  const r = value as AiReply | null;
  return r !== null && typeof r === "object" && ["correct", "partly", "missed"].includes(r.verdict)
    && [r.right, r.fix, r.counterexample].every((text) => typeof text === "string");
}

/** The server's address. While this is empty, the app has no AI feedback and shows no sign of it. */
export const SERVER: string = import.meta.env?.VITE_FEEDBACK_SERVER ?? "";

const PASSCODE = "code-reading-gym/passcode";
export function readPasscode(): string {
  try { return localStorage.getItem(PASSCODE) ?? ""; } catch { return ""; }
}
export function savePasscode(passcode: string) {
  try {
    if (passcode) localStorage.setItem(PASSCODE, passcode);
    else localStorage.removeItem(PASSCODE);
  } catch { /* The app already warns when the browser can't save. */ }
}
export const aiIsOn = () => SERVER !== "" && readPasscode() !== "";

const PROBLEMS: Record<number, string> = {
  401: "The AI feedback passcode isn't right. You can change it from the start page.",
  404: "The AI doesn't know this question yet.",
  429: "That's too many answers in a short time. Wait a minute, then try again.",
};

/** Asks for feedback on one written answer. Throws an Error whose message can be shown to the learner. */
export async function askForFeedback(request: FeedbackRequest): Promise<AiReply> {
  let response: Response;
  try {
    response = await fetch(`${SERVER}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${encodeURIComponent(readPasscode())}` },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new Error("The AI couldn't be reached. You may be offline.");
  }
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({})) as { error?: unknown };
    const explained = response.status >= 502 && typeof error === "string" ? error : "The AI couldn't check this answer.";
    throw new Error(PROBLEMS[response.status] ?? explained);
  }
  const reply: unknown = await response.json().catch(() => null);
  if (!isAiReply(reply)) throw new Error("The AI's reply couldn't be read.");
  return reply;
}
