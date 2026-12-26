import type { PartName } from "./content";
import type { Verdict } from "./marking";

/** What the app sends to the feedback server. The server looks up the question itself. */
export interface FeedbackRequest { item: string; part: PartName; question: string; answer: string }

/** The learner's thinking behind an answer that the app has already marked. */
export interface ReasoningRequest extends FeedbackRequest { verdict: Verdict; thinking: string }

/** One question the learner asked about the code, and the AI's answer. */
export interface Exchange { ask: string; reply: string }
/** A question about the code, asked after the feedback. */
export interface AskRequest extends FeedbackRequest { verdict: Verdict; thinking: string; ask: string; earlier: Exchange[] }

/** The fixed form that the AI fills in. An empty text means there is nothing to say. */
export interface AiReply { verdict: Verdict; right: string; fix: string; counterexample: string }

export const MAX_ANSWER = 1500;
/** Only the latest questions are sent along, so a long talk doesn't cost more and more. */
export const MAX_EARLIER = 5;

export function isAiReply(value: unknown): value is AiReply {
  const r = value as AiReply | null;
  return r !== null && typeof r === "object" && ["correct", "partly", "missed"].includes(r.verdict)
    && [r.right, r.fix, r.counterexample].every((text) => typeof text === "string");
}

/** The server's address. While this is empty, the app has no sync or AI feedback and shows no sign of them. */
export const SERVER: string = import.meta.env?.VITE_FEEDBACK_SERVER ?? "";

const PASSCODE = "code-reading-gym/passcode";
const NO_AI = "code-reading-gym/no-ai";
export function readPasscode(): string {
  try { return localStorage.getItem(PASSCODE) ?? ""; } catch { return ""; }
}
export function savePasscode(passcode: string) {
  try {
    if (passcode) localStorage.setItem(PASSCODE, passcode);
    else localStorage.removeItem(PASSCODE);
  } catch { /* The app already warns when the browser can't save. */ }
}
/** The server says whether the AI may be used with this passcode. */
export function allowAi(allowed: boolean) {
  try {
    if (allowed) localStorage.removeItem(NO_AI);
    else localStorage.setItem(NO_AI, "1");
  } catch { /* The server refuses anyway. */ }
}
function aiIsAllowed() {
  try { return localStorage.getItem(NO_AI) === null; } catch { return true; }
}
export const aiIsOn = () => SERVER !== "" && readPasscode() !== "" && aiIsAllowed();

const PROBLEMS: Record<number, string> = {
  401: "The passcode isn't right. You can change it from the start page.",
  403: "AI feedback is off for your passcode.",
  404: "The AI doesn't know this question yet.",
  429: "That's too many answers in a short time. Wait a minute, then try again.",
};

/** Throws an Error whose message can be shown to the learner. */
async function send(path: string, request: FeedbackRequest): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${SERVER}/${path}`, {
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
    const explained = response.status >= 502 && typeof error === "string" ? error : "The AI couldn't answer.";
    throw new Error(PROBLEMS[response.status] ?? explained);
  }
  return response.json().catch(() => null);
}

const UNREADABLE = "The AI's reply couldn't be read.";
async function checked(path: string, request: FeedbackRequest): Promise<AiReply> {
  const reply = await send(path, request);
  if (!isAiReply(reply)) throw new Error(UNREADABLE);
  return reply;
}
export const askForFeedback = (request: FeedbackRequest) => checked("feedback", request);
export const askAboutThinking = (request: ReasoningRequest) => checked("reasoning", request);
export async function askAboutCode(request: AskRequest): Promise<string> {
  const reply = await send("ask", request) as { reply?: unknown } | null;
  if (typeof reply?.reply !== "string" || reply.reply.trim() === "") throw new Error(UNREADABLE);
  return reply.reply;
}
