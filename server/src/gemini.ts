export interface Settings { AI_KEY: string; AI_MODEL: string }

interface GeminiReply { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] }

/** Sends one filled-in template to Google's Gemini and returns its reply as parsed JSON. To change company, replace this file. */
export async function askModel({ AI_KEY, AI_MODEL }: Settings, instructions: string, input: string, form: object): Promise<unknown> {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": AI_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: "user", parts: [{ text: input }] }],
      store: false,
      generationConfig: {
        thinkingConfig: { thinkingLevel: "MEDIUM" },
        maxOutputTokens: 8000, // This includes the thinking.
        responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: form } },
      },
    }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!response.ok) throw new Error(`Gemini answered ${response.status}: ${(await response.text()).slice(0, 500)}`);
  const candidate = (await response.json() as GeminiReply).candidates?.[0];
  if (candidate?.finishReason !== "STOP") throw new Error(`Gemini's reply ended with ${candidate?.finishReason ?? "nothing"}`);
  return JSON.parse((candidate.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join(""));
}
