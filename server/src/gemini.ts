export interface Settings { AI_KEY: string; AI_MODEL: string }

interface GeminiReply { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] }

/** A problem that the learner may read about: `message` holds no secrets, and `detail` is only for the log. */
export class AiProblem extends Error {
  constructor(message: string, readonly detail = "") { super(message); }
}

function explain(status: number, detail: string): string {
  if (/location is not supported/i.test(detail)) return "Google doesn't accept requests from the server's location.";
  if (/API_KEY_INVALID|API key/i.test(detail) || status === 401) return "Google didn't accept the server's AI key.";
  if (status === 402 || /credit|billing|prepa/i.test(detail)) return "Google says there is a problem with the AI credit or billing.";
  if (status === 403) return "Google says the server's AI key isn't allowed to do this.";
  if (status === 429) return "Google says the AI limit is used up for now.";
  if (status >= 500) return "Google's AI is too busy. Try again in a minute.";
  return "Google didn't accept the request.";
}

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
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1000);
    throw new AiProblem(`${explain(response.status, detail)} (Error ${response.status})`, detail);
  }
  const candidate = (await response.json() as GeminiReply).candidates?.[0];
  if (candidate?.finishReason !== "STOP") throw new Error(`Gemini's reply ended with ${candidate?.finishReason ?? "nothing"}`);
  return JSON.parse((candidate.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join(""));
}
