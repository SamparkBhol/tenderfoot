export const SMALL_MODEL = "@cf/ibm-granite/granite-4.0-h-micro";
export const STRONG_MODEL = "@cf/openai/gpt-oss-20b";
const RATE: Record<string, [number, number]> = { [SMALL_MODEL]: [1542, 10158], [STRONG_MODEL]: [18182, 27273] };
const OPTIONS: Record<string, Record<string, unknown>> = { [STRONG_MODEL]: { reasoning_effort: "low" } };

export interface Reply {
  text: string;
  neurons: number;
}

export async function chat(
  ai: Ai,
  system: string,
  user: string,
  maxTokens: number,
  model = SMALL_MODEL,
  extra: Record<string, unknown> = OPTIONS[model] ?? {}
): Promise<Reply> {
  const res = (await ai.run(model as never, {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user }
    ],
    max_tokens: maxTokens,
    temperature: 0.1,
    ...extra
  } as never)) as {
    response?: string;
    choices?: { message?: { content?: string } }[];
    usage?: { neurons?: number; prompt_tokens?: number; completion_tokens?: number };
  };
  const text = (res.choices?.[0]?.message?.content ?? res.response ?? "").trim();
  const [inRate, outRate] = RATE[model] ?? [30000, 60000];
  const neurons =
    res.usage?.neurons ??
    ((res.usage?.prompt_tokens ?? (system.length + user.length) / 3.5) * inRate +
      (res.usage?.completion_tokens ?? text.length / 3.5) * outRate) /
      1e6;
  return { text, neurons };
}

export function parseJson<T>(text: string): T | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
