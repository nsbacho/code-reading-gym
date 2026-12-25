// A small private server that asks an AI about written answers. It keeps the AI key out of the app.
import { findItem, type PartName } from "../../src/content";
import { type FeedbackRequest, isAiReply, MAX_ANSWER } from "../../src/feedback";
import { AiProblem, askModel, type Settings } from "./gemini";
import { fillTemplate, INSTRUCTIONS, REPLY_FORM } from "./prompt";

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

async function readRequest(request: Request): Promise<FeedbackRequest | null> {
  const body = await request.json().catch(() => null) as Partial<Record<keyof FeedbackRequest, unknown>> | null;
  const { item, part, question, answer } = body ?? {};
  if (![item, part, question, answer].every((value) => typeof value === "string")) return null;
  const text = (answer as string).trim();
  return text === "" || text.length > MAX_ANSWER ? null : { item: item as string, part: part as PartName, question: question as string, answer: text };
}

async function answer(request: Request, env: Env): Promise<{ status: number; body: object }> {
  const problem = (status: number, error: string) => ({ status, body: { error } });
  if (new URL(request.url).pathname !== "/feedback") return problem(404, "Not found");
  if (request.method !== "POST") return problem(405, "Use POST");
  if (!env.PASSCODE || !env.AI_KEY) return problem(503, "The AI feedback server is missing its key or passcode.");
  // One shared limit also slows down anyone guessing passcodes.
  if (!(await env.LIMIT.limit({ key: "everyone" })).success) return problem(429, "Too many requests");
  if (!(await samePasscode(readPasscode(request), env.PASSCODE))) return problem(401, "Wrong passcode");
  const asked = await readRequest(request);
  if (!asked) return problem(400, "The request isn't valid");
  const item = findItem(asked.item, asked.part);
  const question = item?.questions.find((q) => q.id === asked.question);
  if (!item || question?.answer.kind !== "explain") return problem(404, "Unknown question");
  try {
    const reply = await askModel(env, INSTRUCTIONS, fillTemplate(item, question, question.answer, asked.answer), REPLY_FORM);
    if (!isAiReply(reply)) throw new Error("The reply doesn't match the form");
    const { verdict, right, fix, counterexample } = reply;
    return { status: 200, body: { verdict, right, fix, counterexample } };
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
