export interface Settings { AI_KEY: string; AI_MODEL: string }

/** Sends one filled-in template to OpenAI and returns its reply as parsed JSON. To change company, replace this file. */
export async function askModel({ AI_KEY, AI_MODEL }: Settings, instructions: string, input: string, form: object): Promise<unknown> {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${AI_KEY}` },
    body: JSON.stringify({
      model: AI_MODEL,
      instructions,
      input,
      reasoning: { effort: "low" },
      max_output_tokens: 3000,
      store: false,
      text: { format: { type: "json_schema", name: "feedback", strict: true, schema: form } },
    }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!response.ok) throw new Error(`OpenAI answered ${response.status}: ${(await response.text()).slice(0, 500)}`);
  const { status, output = [] } = await response.json() as { status: string; output?: { type: string; content?: { type: string; text?: string }[] }[] };
  if (status !== "completed") throw new Error(`OpenAI's reply was ${status}`);
  const text = output.flatMap((o) => (o.type === "message" ? o.content ?? [] : [])).filter((c) => c.type === "output_text").map((c) => c.text ?? "").join("");
  return JSON.parse(text);
}
