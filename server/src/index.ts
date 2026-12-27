// A small private server that syncs progress between devices, and asks an AI about the learner's answers. It keeps the AI key out of the app.
import { findItem, type Item, type Question } from "../../src/content";
import { type Exchange, type FeedbackRequest, isAiReply, MAX_ANSWER, MAX_EARLIER } from "../../src/feedback";
import { isHandled, shortId } from "../../src/flags";
import type { Verdict } from "../../src/marking";
import { type Item as SyncItem, opinionId, type SyncReply, type SyncRequest } from "../../src/merge";
import { isAboutOldWording, type Opinion } from "../../src/opinions";
import type { Flag } from "../../src/progress";
import { AiProblem, askModel, type Settings } from "./gemini";
import { findPerson, type PeopleSettings, samePasscode } from "./people";
import {
  ASK_FORM, ASK_INSTRUCTIONS, type ExplainQuestion, fillAskTemplate, fillReasoningTemplate, fillTemplate, INSTRUCTIONS, REASONING_INSTRUCTIONS, REPLY_FORM,
} from "./prompt";

export { ProgressRecord } from "./record";

interface Limit { limit: (options: { key: string }) => Promise<{ success: boolean }> }
export interface Env extends Settings, PeopleSettings {
  /** The app's address. Browsers block other sites from reading replies. */
  APP_ORIGIN: string;
  /** Optional. Whoever has it can read the owner's open flags and question ratings, and nothing else. */
  READ_KEY?: string;
  LIMIT: Limit;
  SYNC_LIMIT: Limit;
  /** One progress record per person. */
  RECORDS: { idFromName: (name: string) => unknown; get: (id: never) => { fetch: (url: string, init: RequestInit) => Promise<Response> } };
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

const MAX_SYNC_ITEM = 500_000;
const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isDate = (value: unknown) => typeof value === "string" && !Number.isNaN(Date.parse(value));

/** Refuses anything the app could never have made, because every device of this person would receive it. */
function isSyncItem(value: unknown): value is SyncItem {
  if (!isObject(value) || !isText(value.id, 100) || !isObject(value.body)) return false;
  const { kind, id, body } = value;
  if (JSON.stringify(body).length > MAX_SYNC_ITEM) return false;
  if (kind === "level") return id === "level" && Number.isInteger(body.level) && typeof body.at === "string";
  if (kind === "flag") return body.removed === true || (body.id === id && isText(body.exerciseId) && isText(body.part) && typeof body.note === "string" && isDate(body.at));
  if (kind === "opinion") {
    return isText(body.exerciseId) && isText(body.part) && id === `${body.exerciseId}/${body.part}`
      && ["good", "unclear", "drop", "none"].includes(body.choice as string) && typeof body.note === "string" && isDate(body.at);
  }
  return kind === "attempt" && body.id === id && isText(body.exerciseId) && isText(body.part) && isDate(body.submittedAt)
    && isObject(body.answers) && isObject(body.ratings) && Object.values(body.ratings).every((r) => isObject(r) && isVerdict(r.verdict) && isText(r.by) && isDate(r.at));
}

type Result = { status: number; body: object };
const problem = (status: number, error: string): Result => ({ status, body: { error } });

async function sync(request: Request, env: Env): Promise<Result> {
  if (!env.PASSCODE) return problem(503, "The server is missing its passcode.");
  if (!(await env.SYNC_LIMIT.limit({ key: "everyone" })).success) return problem(429, "Too many requests");
  const person = await findPerson(readPasscode(request), env);
  if (!person) return problem(401, "Wrong passcode");
  const asked = await request.json().catch(() => null) as Partial<SyncRequest> | null;
  if (!isObject(asked) || !Number.isInteger(asked.since) || !Array.isArray(asked.items) || !asked.items.every(isSyncItem)
    || !(asked.format === undefined || Number.isInteger(asked.format))) return problem(400, "The request isn't valid");
  // Without this check, entering someone else's passcode would mix two people's progress.
  if (asked.person !== undefined && asked.person !== person.id) return problem(409, "This progress belongs to someone else");
  const record = env.RECORDS.get(env.RECORDS.idFromName(person.id) as never);
  const response = await record.fetch("https://record/", { method: "POST", body: JSON.stringify({ since: asked.since, items: asked.items, format: asked.format }) });
  if (!response.ok) return problem(502, "The progress record couldn't be read");
  const reply: SyncReply = { person: person.id, ai: person.ai, ...await response.json() as Pick<SyncReply, "rev" | "items" | "format"> };
  return { status: 200, body: reply };
}

/** Lists the owner's open flags, or their ratings of the questions, for whoever fixes the questions. The key for it opens nothing else, and a passcode doesn't work here. */
async function readList(list: "flags" | "ratings", request: Request, env: Env): Promise<Result> {
  // Copying a key in a terminal often takes a line break along, which a request can't hold.
  const key = env.READ_KEY?.trim();
  if (!key) return problem(503, "The server is missing its read key.");
  if (!(await env.SYNC_LIMIT.limit({ key: "read" })).success) return problem(429, "Too many requests");
  if (!(await samePasscode(readPasscode(request).trim(), key))) return problem(401, "Wrong key");
  const response = await env.RECORDS.get(env.RECORDS.idFromName("owner") as never).fetch("https://record/", { method: "GET" });
  if (!response.ok) return problem(502, "The progress record couldn't be read");
  const { flags, opinions } = await response.json() as { flags: Flag[]; opinions: Opinion[] };
  // An unclear question that has been reworded waits for a new rating.
  if (list === "ratings") return { status: 200, body: { ratings: opinions.filter((o) => o.choice !== "none" && !isAboutOldWording(opinionId(o), o.at)) } };
  // A fixed flag stays in the record until a device opens the app, so it is left out here.
  return { status: 200, body: { flags: flags.filter((flag) => !isHandled(flag)).map((flag) => ({ ...flag, id: shortId(flag) })) } };
}

async function answer(request: Request, env: Env): Promise<Result> {
  const { pathname } = new URL(request.url);
  if (pathname === "/flags" || pathname === "/ratings") return request.method === "GET" ? readList(pathname === "/flags" ? "flags" : "ratings", request, env) : problem(405, "Use GET");
  const task = TASKS[pathname];
  if (!task && pathname !== "/sync") return problem(404, "Not found");
  if (request.method !== "POST") return problem(405, "Use POST");
  if (!task) return sync(request, env);
  if (!env.PASSCODE || !env.AI_KEY) return problem(503, "The AI feedback server is missing its key or passcode.");
  // One shared limit also slows down anyone guessing passcodes.
  if (!(await env.LIMIT.limit({ key: "everyone" })).success) return problem(429, "Too many requests");
  const person = await findPerson(readPasscode(request), env);
  if (!person) return problem(401, "Wrong passcode");
  if (!person.ai) return problem(403, "AI feedback is off for this person");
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
