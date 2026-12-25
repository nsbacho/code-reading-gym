import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPack } from "../tools/check.mjs";

// A small, correct pack that each test breaks in one way.
function goodPack() {
  const explain = {
    id: "why", prompt: "Why?",
    answer: { kind: "explain", model: "Because.", lookFor: ["Did you say why?"], slips: [{ says: "No reason.", why: "There is one." }] },
  };
  return {
    format: "draft-5", packId: "test.pack", title: "Test", language: "java",
    exercises: [{
      id: "double", status: "draft", type: "edge-cases", level: 1, title: "Double", topics: ["1.9"], trap: "None.",
      code: ["public static int twice(int n)", "{", "    return n * 2;", "}"],
      questions: [
        { id: "values", prompt: "Values?", answer: { kind: "cases", rows: [{ input: "twice(3)", expected: "6", why: "3 * 2" }] } },
        explain,
      ],
      takeaway: "Multiply.",
      followUp: {
        code: ["int x = 0;", "for (int i = 0; i < 2; i++)", "{", "    x += i;", "    // checkpoint", "}"],
        questions: [{
          id: "trace", prompt: "Trace.", explanation: "Two passes.",
          answer: { kind: "trace", columns: ["i", "x"], rows: [["0", "0"], ["1", "1"]], commonWrong: [] },
        }],
      },
    }],
  };
}

async function problemsAfter(change, options) {
  const pack = goodPack();
  change(pack.exercises[0], pack);
  return (await checkPack(pack, options)).problems;
}
const noRun = { run: false };

test("accepts a correct pack and runs its answers", async () => {
  const { problems, ran } = await checkPack(goodPack());
  assert.deepEqual(problems, []);
  assert.equal(ran, 2);
});

test("catches a wrong value", async () => {
  const problems = await problemsAfter((e) => { e.questions[0].answer.rows[0].expected = "7"; });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /answer key says "7", but Java gives "6"/);
});

test("catches a wrong trace", async () => {
  const problems = await problemsAfter((e) => { e.followUp.questions[0].answer.rows.pop(); });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /follow-up \/ trace: the answer key says/);
});

test("catches code that does not compile", async () => {
  const problems = await problemsAfter((e) => { e.code[2] = "    return n * 2"; });
  assert.ok(problems.some((p) => /does not compile/.test(p)));
});

test("catches an error the key does not expect, and an expected one that never happens", async () => {
  const unexpected = await problemsAfter((e) => { e.questions[0].answer.rows[0].input = "twice(1 / 0)"; });
  assert.match(unexpected.join(), /stopped with ArithmeticException/);
  const missing = await problemsAfter((e) => {
    e.questions[0].answer.rows[0] = { input: "twice(3)", throws: "ArithmeticException", why: "It does not." };
  });
  assert.match(missing.join(), /expected ArithmeticException, but got "6"/);
});

test("accepts the exact error the key expects", async () => {
  assert.deepEqual(await problemsAfter((e) => {
    e.questions[0].answer.rows[0] = { input: "twice(1 / 0)", throws: "ArithmeticException", why: "Division by zero." };
  }), []);
});

test("stops a loop that never ends", async () => {
  const problems = await problemsAfter((e) => { e.followUp.code[1] = "for (int i = 0; i < 2; i += 0)"; }, { timeout: 3000 });
  assert.match(problems.join(), /did not finish in 3 seconds/);
});

test("proves changed code and claims", async () => {
  const change = (expected) => (e) => {
    e.questions[0].check = { replace: [["n * 2", "n * 3"]] };
    e.questions[0].answer.rows[0].expected = "9";
    e.proofs = [{ claim: "Twice 5 is 10.", run: "System.out.print(twice(5));", expected }];
  };
  assert.deepEqual(await problemsAfter(change("10")), []);
  assert.match((await problemsAfter(change("11"))).join(), /proof "Twice 5 is 10\."/);
});

const structural = {
  "an unknown field": [(e) => { e.hint = "x"; }, /unknown field "hint"/],
  "a missing follow-up": [(e) => { delete e.followUp; }, /missing "followUp"/],
  "an unknown exercise type": [(e) => { e.type = "quiz"; }, /unknown type "quiz"/],
  "a repeated question id": [(e) => { e.questions[1].id = "values"; }, /repeats the question id/],
  "a repeated exercise id": [(e, pack) => { pack.exercises.push(structuredClone(e)); }, /used twice/],
  "a written answer with no likely misreading": [(e) => { e.questions[1].answer.slips = []; }, /at least one likely misreading/],
  "replacement text that is not in the code": [(e) => { e.questions[0].check = { replace: [["n * 9", "n"]] }; }, /appears 0 times/],
  "a trace row with a missing value": [(e) => { e.followUp.questions[0].answer.rows[0] = ["0"]; }, /one text value per column/],
  "a right answer listed as wrong": [(e) => {
    e.followUp.questions[0].answer.commonWrong = [{ rows: [["0", "0"], ["1", "1"]], why: "x" }];
  }, /lists the right answer as a wrong one/],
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
