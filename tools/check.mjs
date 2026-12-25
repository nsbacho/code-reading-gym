// Checks exercise packs: their structure, AP CSA limits, and every answer that Java can prove.
// Usage: node tools/check.mjs [--no-run] pack.json [more.json]
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const TYPES = [
  "output-prediction",
  "code-tracing",
  "references",
  "algorithm-recognition",
  "summarizing",
  "logical-error",
  "edge-cases",
  "comparing-solutions",
];

// What each object may contain. A trailing "?" marks an optional field.
const SHAPES = {
  pack: { format: "string", packId: "string", title: "string", language: "string", exercises: "list" },
  exercise: {
    id: "string", status: "string", type: "string", level: "number", title: "string", topics: "strings",
    trap: "string", "intro?": "string", code: "lines", "usage?": "lines", questions: "list",
    "picture?": "lines", takeaway: "string", followUp: "object", "proofs?": "list",
  },
  followUp: { "intro?": "string", code: "lines", "usage?": "lines", questions: "list", "proofs?": "list" },
  question: { id: "string", prompt: "string", answer: "object", "explanation?": "string", "check?": "object" },
  check: { "replace?": "list", "run?": "string" },
  explain: { kind: "string", model: "string", lookFor: "strings", slips: "list" },
  slip: { says: "string", why: "string" },
  cases: { kind: "string", rows: "list" },
  case: { input: "string", "expected?": "string", "throws?": "string", why: "string" },
  output: { kind: "string", expected: "string", commonWrong: "list" },
  wrongOutput: { text: "string", why: "string" },
  trace: { kind: "string", columns: "strings", rows: "list", commonWrong: "list" },
  wrongTrace: { rows: "list", why: "string" },
  proof: { claim: "string", "replace?": "list", "useUsage?": "boolean", "run?": "string", expected: "string" },
};

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isStrings = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);
const TESTS = {
  string: isText,
  number: Number.isInteger,
  boolean: (v) => typeof v === "boolean",
  object: (v) => v !== null && typeof v === "object" && !Array.isArray(v),
  list: Array.isArray,
  strings: isStrings,
  lines: (v) => Array.isArray(v) && v.some(isText) && v.every((l) => typeof l === "string" && !l.includes("\n")),
};

const OUTSIDE_AP = [
  [/\b(long|short|byte|float|char)\b/, "uses a primitive type other than int, double or boolean"],
  [/(\+\+|--)\w/, "uses ++ or -- before a variable"],
  [/\[[^\]]*(\+\+|--)[^\]]*\]/, "uses ++ or -- inside an index"],
  [/\b(extends|implements|interface|switch|do|try|catch)\b/, "uses a language feature outside AP CSA"],
  [/\b(StringBuilder|charAt|HashMap|HashSet|Iterator|stream)\b/, "uses a class or method outside AP CSA"],
  [/->/, "uses a lambda"],
];
const withoutTextAndComments = (code) => code.replace(/"(\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/gm, "");

const quoted = (value) => (value === undefined ? "nothing" : JSON.stringify(value));

/** Returns structural problems, plus the Java jobs that prove the answers. */
export function inspectPack(pack) {
  const problems = [];
  const jobs = [];
  const say = (where, message) => problems.push(`${where}: ${message}`);

  function shape(value, name, where) {
    if (!TESTS.object(value)) {
      say(where, "should be an object");
      return false;
    }
    let ok = true;
    const allowed = new Map(Object.entries(SHAPES[name]).map(([k, t]) => [k.replace("?", ""), [t, k.endsWith("?")]]));
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) { say(where, `has an unknown field "${key}"`); ok = false; }
    }
    for (const [key, [type, optional]] of allowed) {
      if (value[key] === undefined) {
        if (!optional) { say(where, `is missing "${key}"`); ok = false; }
      } else if (!TESTS[type](value[key])) {
        say(where, `"${key}" is not a valid ${type}`);
        ok = false;
      }
    }
    return ok;
  }

  function swap(code, pairs = [], where) {
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((p) => typeof p === "string") || pair[0] === "") {
        say(where, "each replacement needs the old text and the new text");
        return null;
      }
      const found = code.split(pair[0]).length - 1;
      if (found !== 1) {
        say(where, `replacement text ${quoted(pair[0])} appears ${found} times, not once`);
        return null;
      }
      code = code.replace(pair[0], () => pair[1]);
    }
    return code;
  }

  // Replacements may touch the main code or the code that uses it.
  function swapParts({ code, usage }, pairs, where) {
    const divider = "\n//// usage ////\n";
    const joined = swap(usage === undefined ? code : code + divider + usage, pairs, where);
    if (joined === null) return null;
    const [newCode, newUsage] = joined.split(divider);
    return { code: newCode, usage: newUsage };
  }

  function sameRows(rows, columns, where) {
    if (rows.length > 0 && rows.every((r) => Array.isArray(r) && r.length === columns.length && r.every((c) => typeof c === "string"))) return true;
    say(where, "each row needs one text value per column");
    return false;
  }

  function question(q, part, where) {
    if (!shape(q, "question", where)) return;
    if (q.check && !shape(q.check, "check", `${where} check`)) return;
    const a = q.answer;
    if (!["explain", "cases", "output", "trace"].includes(a.kind)) return say(where, `has an unknown answer kind ${quoted(a.kind)}`);
    if (!shape(a, a.kind, where)) return;
    const changed = swapParts(part, q.check?.replace, where);
    if (changed === null) return;
    const { code, usage } = changed;

    if (a.kind === "explain") {
      if (a.slips.length === 0) say(where, "needs at least one likely misreading");
      a.slips.forEach((s, i) => shape(s, "slip", `${where} slip ${i + 1}`));
      return;
    }
    if (a.kind === "cases") {
      if (a.rows.length === 0) say(where, "needs at least one row");
      a.rows.forEach((row, i) => {
        const at = `${where} row ${i + 1}`;
        if (!shape(row, "case", at)) return;
        if ((row.expected === undefined) === (row.throws === undefined)) return say(at, 'needs either "expected" or "throws"');
        const run = (q.check?.run ?? "System.out.print(INPUT);").replaceAll("INPUT", () => row.input);
        jobs.push({ where: at, code, body: run, expected: row.expected, throws: row.throws });
      });
      return;
    }
    if (!isText(q.explanation)) say(where, "needs an explanation");
    if (a.kind === "output") {
      a.commonWrong.forEach((w, i) => {
        if (shape(w, "wrongOutput", `${where} wrong answer ${i + 1}`) && w.text === a.expected) say(where, "lists the right answer as a wrong one");
      });
      const body = (usage ? `${usage}\n` : "") + (q.check?.run ?? "");
      jobs.push({ where, code, body, expected: a.expected });
      return;
    }
    if (!sameRows(a.rows, a.columns, where)) return;
    a.commonWrong.forEach((w, i) => {
      const at = `${where} wrong answer ${i + 1}`;
      if (shape(w, "wrongTrace", at) && sameRows(w.rows, a.columns, at) && quoted(w.rows) === quoted(a.rows)) say(where, "lists the right answer as a wrong one");
    });
    const whole = usage ? `${code}\n${usage}` : code;
    if (whole.split("// checkpoint").length !== 2) return say(where, "a trace needs exactly one // checkpoint line in its code");
    const print = `System.out.println(${a.columns.map((c) => `(${c})`).join(' + "\\t" + ')});`;
    const mark = (text) => text.replace("// checkpoint", () => print);
    jobs.push({ where, code: mark(code), body: usage ? mark(usage) : "", expected: a.rows.map((r) => r.join("\t")).join("\n") });
  }

  function part(value, where) {
    const text = { code: value.code.join("\n"), usage: value.usage?.join("\n") };
    const plain = withoutTextAndComments(`${text.code}\n${text.usage ?? ""}`);
    for (const [pattern, message] of OUTSIDE_AP) if (pattern.test(plain)) say(where, message);
    if (value.questions.length === 0) say(where, "has no questions");
    const seen = new Set();
    for (const q of value.questions) {
      if (seen.has(q?.id)) say(where, `repeats the question id ${quoted(q.id)}`);
      seen.add(q?.id);
      question(q, text, `${where} / ${q?.id}`);
    }
    // Every part must at least compile, even if none of its answers can be run.
    jobs.push({ where: `${where} (compiles)`, code: text.code, body: `if (false) {\n${text.usage ?? ""}\n}`, expected: undefined, compileOnly: true });
    for (const p of value.proofs ?? []) {
      const at = `${where} / proof "${p?.claim}"`;
      if (!shape(p, "proof", at)) continue;
      const changed = swapParts(text, p.replace, at);
      if (changed) jobs.push({ where: at, code: changed.code, body: `${p.useUsage ? `${changed.usage}\n` : ""}${p.run ?? ""}`, expected: p.expected });
    }
  }

  if (!shape(pack, "pack", "pack")) return { problems, jobs };
  const ids = new Set();
  for (const e of pack.exercises) {
    const where = e?.id ?? "exercise with no id";
    if (ids.has(e?.id)) say(where, "this exercise id is used twice");
    ids.add(e?.id);
    if (!shape(e, "exercise", where)) continue;
    if (!TYPES.includes(e.type)) say(where, `has an unknown type ${quoted(e.type)}`);
    if (!["draft", "ready"].includes(e.status)) say(where, 'status should be "draft" or "ready"');
    if (e.level < 1 || e.level > 5) say(where, "level should be from 1 to 5");
    for (const t of e.topics) if (!/^[1-4]\.\d{1,2}$/.test(t)) say(where, `topic ${quoted(t)} is not an AP CSA topic number`);
    part(e, where);
    if (shape(e.followUp, "followUp", `${where} / follow-up`)) part(e.followUp, `${where} / follow-up`);
  }
  return { problems, jobs };
}

const DECLARATION = /^\s*public\s+(static|class)\b/m;

export function javaSource({ code, body }) {
  // Code that declares methods or classes goes beside main. Loose statements go inside it.
  const declares = DECLARATION.test(code);
  const members = declares ? code.replace(/^(\s*)public class /gm, "$1static class ") : "";
  return `import java.util.*;\npublic class Main\n{\n${members}\npublic static void main(String[] args)\n{\n${declares ? "" : code}\n${body}\n}\n}\n`;
}

function runJava(file, timeout) {
  return new Promise((done) => {
    execFile("java", ["-XX:TieredStopAtLevel=1", file], { timeout, killSignal: "SIGKILL", maxBuffer: 1 << 20 }, (error, stdout, stderr) =>
      done({ error, stdout: stdout.replace(/\r\n/g, "\n").replace(/\n$/, ""), stderr }));
  });
}

async function runJob(job, folder, index, timeout) {
  const file = join(folder, `Job${index}.java`);
  await writeFile(file, javaSource(job));
  const { error, stdout, stderr } = await runJava(file, timeout);
  if (error?.code === "ENOENT") throw new Error("Java was not found. Install JDK 17 or later, then run this again.");
  if (error?.killed) return `${job.where}: did not finish in ${timeout / 1000} seconds`;
  if (/error: compilation failed/.test(stderr)) {
    return `${job.where}: does not compile\n    ${stderr.split("\n").filter((l) => /error:/.test(l)).join("\n    ")}`;
  }
  const thrown = /Exception in thread "main" (?:[\w.]+\.)?(\w+)/.exec(stderr)?.[1];
  if (job.throws) return thrown === job.throws ? null : `${job.where}: expected ${job.throws}, but got ${thrown ?? quoted(stdout)}`;
  if (error) return `${job.where}: stopped with ${thrown ?? error.message}`;
  if (job.compileOnly || stdout === job.expected) return null;
  return `${job.where}: the answer key says ${quoted(job.expected)}, but Java gives ${quoted(stdout)}`;
}

/** Checks a parsed pack. Returns its problems and how many answers were run. */
export async function checkPack(pack, { run = true, timeout = 20000 } = {}) {
  const { problems, jobs } = inspectPack(pack);
  if (!run) return { problems, ran: 0 };
  const folder = await mkdtemp(join(tmpdir(), "gym-check-"));
  const results = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      results[i] = await runJob(jobs[i], folder, i, timeout);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  return { problems: [...problems, ...results.filter(Boolean)], ran: jobs.filter((j) => !j.compileOnly).length };
}

async function main(args) {
  const run = !args.includes("--no-run");
  const files = args.filter((a) => a !== "--no-run");
  if (files.length === 0) {
    console.error("Usage: node tools/check.mjs [--no-run] pack.json [more.json]");
    return 2;
  }
  let failed = false;
  for (const file of files) {
    let pack;
    try {
      pack = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      console.log(`${file}: can't be read as JSON. ${error.message}`);
      failed = true;
      continue;
    }
    const { problems, ran } = await checkPack(pack, { run });
    failed ||= problems.length > 0;
    console.log(problems.length === 0
      ? `${file}: ${pack.exercises.length} exercises OK, ${ran} answers and claims run in Java`
      : `${file}: ${problems.length} problem${problems.length === 1 ? "" : "s"}\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    return 2;
  });
}
