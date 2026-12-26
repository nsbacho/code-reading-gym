// Sends the sample answers to the feedback server and compares its verdicts with the expected ones. This uses paid credit.
// Usage: FEEDBACK_SERVER=https://... FEEDBACK_PASSCODE=... node tools/judge.mjs
import { readFile } from "node:fs/promises";

const { FEEDBACK_SERVER: server, FEEDBACK_PASSCODE: passcode } = process.env;
if (!server || !passcode) {
  console.error("Set FEEDBACK_SERVER and FEEDBACK_PASSCODE first.");
  process.exit(2);
}
const samples = JSON.parse(await readFile(new URL("../server/samples.json", import.meta.url), "utf8"));
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

async function ask({ item, part, answer, mark, thinking }) {
  const question = part === "deeper" ? "deeper" : item.split(".")[1];
  for (let tries = 0; tries < 3; tries++) {
    const response = await fetch(`${server}/${thinking ? "reasoning" : "feedback"}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${encodeURIComponent(passcode)}` },
      body: JSON.stringify({ item, part, question, answer, ...(thinking && { verdict: mark, thinking }) }),
    });
    if (response.ok) return response.json();
    if (response.status !== 429) throw new Error(`${response.status} ${await response.text()}`);
    await wait(30); // The server allows 15 answers a minute.
  }
  throw new Error("The server kept saying there were too many requests");
}

let agreed = 0;
for (const sample of samples) {
  const reply = await ask(sample).catch((error) => ({ verdict: "failed", fix: error.message }));
  const ok = sample.expect.includes(reply.verdict);
  if (ok) agreed++;
  console.log(`${ok ? "ok      " : "DIFFERS "}${sample.item} ${sample.part}: "${sample.answer}"${sample.thinking ? `, because "${sample.thinking}"` : ""}\n  expected ${sample.expect.join(" or ")}, got ${reply.verdict}`);
  for (const name of ["right", "fix", "counterexample"]) if (reply[name]) console.log(`  ${name}: ${reply[name]}`);
}
console.log(`\n${agreed} of ${samples.length} verdicts agreed.`);
process.exitCode = agreed === samples.length ? 0 : 1;
