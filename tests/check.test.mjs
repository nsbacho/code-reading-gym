import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPack } from "../tools/check.mjs";

// A small, correct pack that each test breaks in one way.
function goodPack() {
  const why = {
    prompt: "Why?",
    answer: { kind: "explain", model: "Because.", lookFor: ["Did you say why?"], slips: [{ says: "No reason.", why: "There is one." }] },
  };
  const call = {
    prompt: "What does this call return?", input: "twice(3)", explanation: "3 * 2",
    answer: { kind: "value", expected: "6", commonWrong: [{ text: "9", why: "That is 3 * 3." }] },
  };
  return {
    format: "draft-6", packId: "test.pack", title: "Test", language: "java",
    snippets: [{
      id: "double", status: "draft", level: 1, title: "Double", topics: ["1.9"], trap: "None.",
      code: ["public static int twice(int n)", "{", "    return n * 2;", "}"],
      takeaway: "Multiply.",
      questions: [
        { id: "call", type: "code-tracing", ...call, deeper: why },
        { id: "why", type: "edge-cases", ...structuredClone(why), deeper: structuredClone(call) },
      ],
      followUp: {
        code: ["int x = 0;", "for (int i = 0; i < 2; i++)", "{", "    x += i;", "    // checkpoint", "}"],
        question: {
          id: "trace", type: "code-tracing", prompt: "Trace.", explanation: "Two passes.",
          answer: { kind: "trace", columns: ["i", "x"], rows: [["0", "0"], ["1", "1"]], commonWrong: [] },
        },
      },
    }],
  };
}

async function problemsAfter(change, options) {
  const pack = goodPack();
  change(pack.snippets[0], pack);
  return (await checkPack(pack, options)).problems;
}
const noRun = { run: false };

test("accepts a correct pack and runs its answers", async () => {
  const { problems, ran } = await checkPack(goodPack());
  assert.deepEqual(problems, []);
  assert.equal(ran, 3);
});

test("catches a wrong value", async () => {
  const problems = await problemsAfter((e) => { e.questions[0].answer.expected = "7"; });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /answer key says "7", but Java gives "6"/);
});

test("catches a wrong trace", async () => {
  const problems = await problemsAfter((e) => { e.followUp.question.answer.rows.pop(); });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /follow-up: the answer key says/);
});

test("catches code that does not compile", async () => {
  const problems = await problemsAfter((e) => { e.code[2] = "    return n * 2"; });
  assert.ok(problems.some((p) => /does not compile/.test(p)));
});

test("catches an error the key does not expect, and an expected one that never happens", async () => {
  const unexpected = await problemsAfter((e) => { e.questions[0].input = "twice(1 / 0)"; });
  assert.match(unexpected.join(), /stopped with ArithmeticException/);
  const missing = await problemsAfter((e) => {
    e.questions[0].answer = { kind: "value", throws: "ArithmeticException", canError: true, commonWrong: [] };
  });
  assert.match(missing.join(), /expected ArithmeticException, but got "6"/);
});

test("accepts the exact error the key expects", async () => {
  assert.deepEqual(await problemsAfter((e) => {
    e.questions[0].input = "twice(1 / 0)";
    e.questions[0].answer = { kind: "value", throws: "ArithmeticException", canError: true, commonWrong: [] };
  }), []);
});

test("stops a loop that never ends", async () => {
  const problems = await problemsAfter((e) => { e.followUp.code[1] = "for (int i = 0; i < 2; i += 0)"; }, { timeout: 3000 });
  assert.match(problems.join(), /did not finish in 3 seconds/);
});

test("proves changed code and claims", async () => {
  const change = (expected) => (e) => {
    e.questions[0].change = [["n * 2", "n * 3"]];
    e.questions[0].answer = { kind: "value", expected: "9", commonWrong: [] };
    e.questions[1].deeper.check = { replace: [["n * 2", "n * 4"]] };
    e.questions[1].deeper.answer.expected = "12";
    e.proofs = [{ claim: "Twice 5 is 10.", run: "System.out.print(twice(5));", expected }];
  };
  assert.deepEqual(await problemsAfter(change("10")), []);
  assert.match((await problemsAfter(change("11"))).join(), /proof "Twice 5 is 10\."/);
});

const structural = {
  "an unknown field": [(e) => { e.hint = "x"; }, /unknown field "hint"/],
  "a missing follow-up": [(e) => { delete e.followUp; }, /missing "followUp"/],
  "a missing deeper question": [(e) => { delete e.questions[0].deeper; }, /missing "deeper"/],
  "code that can't come back": [(e) => { e.questions.pop(); }, /at least two questions/],
  "an error answer without the Error button": [(e) => { e.questions[0].answer = { kind: "value", throws: "ArithmeticException", commonWrong: [] }; }, /needs "canError"/],
  "an unmatched backtick": [(e) => { e.questions[0].prompt = "What is `x?"; }, /unmatched `/],
  "an unknown question type": [(e) => { e.questions[0].type = "quiz"; }, /unknown type "quiz"/],
  "a repeated question id": [(e) => { e.questions[1].id = "call"; }, /repeats the question id/],
  "a repeated snippet id": [(e, pack) => { pack.snippets.push(structuredClone(e)); }, /used twice/],
  "a written answer with no likely misreading": [(e) => { e.questions[1].answer.slips = []; }, /at least one likely misreading/],
  "replacement text that is not in the code": [(e) => { e.questions[0].check = { replace: [["n * 9", "n"]] }; }, /appears 0 times/],
  "a trace row with a missing value": [(e) => { e.followUp.question.answer.rows[0] = ["0"]; }, /one text value per column/],
  "a right answer listed as wrong": [(e) => {
    e.followUp.question.answer.commonWrong = [{ rows: [["0", "0"], ["1", "1"]], why: "x" }];
  }, /lists the right answer as a wrong one/],
  "a line too wide for a phone": [(e) => { e.code[2] = "    return n * 2; // This comment makes the line too long."; }, /only 44 fit on a phone/],
  "a type outside AP CSA": [(e) => { e.code[0] = "public static int twice(long n)"; }, /primitive type other than/],
  "++ before a variable": [(e) => { e.followUp.code[1] = "for (int i = 0; i < 2; ++i)"; }, /before a variable/],
};
for (const [name, [change, message]] of Object.entries(structural)) {
  test(`catches ${name}`, async () => {
    assert.match((await problemsAfter(change, noRun)).join("\n"), message);
  });
}

test("ignores AP limits inside text and comments", async () => {
  assert.deepEqual(await problemsAfter((e) => { e.code[2] = '    return n * 2; // a long, "do" comment'; }, noRun), []);
});

test("reports a method name without parentheses, but not a variable", async () => {
  const problems = await problemsAfter((s) => { s.takeaway = "`twice` doubles `n`, and `twice(1)` is 2. So does `twice()`."; }, { run: false });
  assert.deepEqual(problems, ["double: write the method name `twice` as `twice()`"]);
});
