// A small private server that asks an AI about the learner's answers. It keeps the AI key out of the app.
import { findItem, type Item, type Question } from "../../src/content";
import { type Exchange, type FeedbackRequest, isAiReply, MAX_ANSWER, MAX_EARLIER } from "../../src/feedback";
import type { Verdict } from "../../src/marking";
import { AiProblem, askModel, type Settings } from "./gemini";
import {
  ASK_FORM, ASK_INSTRUCTIONS, type ExplainQuestion, fillAskTemplate, fillReasoningTemplate, fillTemplate, INSTRUCTIONS, REASONING_INSTRUCTIONS, REPLY_FORM,
} from "./prompt";

export interface Env extends Settings {
  PASSCODE: string;
  /** The app's address. Browsers block other sites from reading replies. */
  APP_ORIGIN: string;
  LIMIT: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
}

async function samePasscode(given: string, expected: string): Promise<boolean> {
  const hash = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]!), 0) === 0;
}

function readPasscode(request: Request): string {
  try {
    return decodeURIComponent(request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "");
  } catch {
    return "";
  }
}

type Fields = Record<string, unknown>;
const isText = (value: unknown, max = MAX_ANSWER): value is string => typeof value === "string" && value.trim() !== "" && value.length <= max;
const isVerdict = (value: unknown): value is Verdict => ["correct", "partly", "missed"].includes(value as string);
const isExchange = (value: unknown): value is Exchange => isText((value as Exchange | null)?.ask) && isText((value as Exchange | null)?.reply, 4000);

/** What to send to the AI, or why the request can't be answered. */
type Task = { instructions: string; input: string; form: object } | "invalid" | "unknown";

/** Each address turns the app's request into one filled-in template. */
const TASKS: Record<string, (item: Item, question: Question, asked: FeedbackRequest & Fields) => Task> = {
  "/feedback": (item, question, { answer }) => {
    if (question.answer.kind !== "explain") return "unknown";
    return { instructions: INSTRUCTIONS, input: fillTemplate(item, question as ExplainQuestion, answer.trim()), form: REPLY_FORM };
  },
  "/reasoning": (item, question, asked) => {
    const { verdict, thinking } = asked;
    if (question.answer.kind === "explain") return "unknown";
    if (!isVerdict(verdict) || !isText(thinking)) return "invalid";
    return { instructions: REASONING_INSTRUCTIONS, input: fillReasoningTemplate(item, question, { ...asked, verdict, thinking }), form: REPLY_FORM };
  },
  "/ask": (item, question, asked) => {
    const { verdict, thinking, ask, earlier } = asked;
    if (!isVerdict(verdict) || !(thinking === "" || isText(thinking)) || !isText(ask)) return "invalid";
    if (!Array.isArray(earlier) || earlier.length > MAX_EARLIER || !earlier.every(isExchange)) return "invalid";
    return { instructions: ASK_INSTRUCTIONS, input: fillAskTemplate(item, question, { ...asked, verdict, thinking, ask, earlier }), form: ASK_FORM };
  },
};

/** Keeps only the fields of the form, or returns null when the AI didn't follow it. */
function readReply(form: object, reply: unknown): object | null {
  if (form === ASK_FORM) {
    const text = (reply as { reply?: unknown } | null)?.reply;
    return isText(text, 4000) ? { reply: text } : null;
  }
  if (!isAiReply(reply)) return null;
  const { verdict, right, fix, counterexample } = reply;
  return { verdict, right, fix, counterexample };
}

async function answer(request: Request, env: Env): Promise<{ status: number; body: object }> {
  const problem = (status: number, error: string) => ({ status, body: { error } });
  const task = TASKS[new URL(request.url).pathname];
  if (!task) return problem(404, "Not found");
  if (request.method !== "POST") return problem(405, "Use POST");
  if (!env.PASSCODE || !env.AI_KEY) return problem(503, "The AI feedback server is missing its key or passcode.");
  // One shared limit also slows down anyone guessing passcodes.
  if (!(await env.LIMIT.limit({ key: "everyone" })).success) return problem(429, "Too many requests");
  if (!(await samePasscode(readPasscode(request), env.PASSCODE))) return problem(401, "Wrong passcode");
  const asked = await request.json().catch(() => null) as (FeedbackRequest & Fields) | null;
  if (!asked || ![asked.item, asked.part, asked.question, asked.answer].every((value) => isText(value))) return problem(400, "The request isn't valid");
  const item = findItem(asked.item, asked.part);
  const question = item?.questions.find((q) => q.id === asked.question);
  const ready = item && question ? task(item, question, asked) : "unknown";
  if (ready === "unknown") return problem(404, "Unknown question");
  if (ready === "invalid") return problem(400, "The request isn't valid");
  try {
    const body = readReply(ready.form, await askModel(env, ready.instructions, ready.input, ready.form));
    if (!body) throw new Error("The reply doesn't match the form");
    return { status: 200, body };
  } catch (error) {
    // The log holds the reason, never the learner's answer.
    console.error(error instanceof Error ? error.message : "Unknown problem", error instanceof AiProblem ? error.detail : "");
    return problem(502, error instanceof AiProblem ? error.message : "The AI couldn't answer.");
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const headers = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN, "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400", Vary: "Origin", "Cache-Control": "no-store",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const { status, body } = await answer(request, env);
    return Response.json(body, { status, headers });
  },
};
