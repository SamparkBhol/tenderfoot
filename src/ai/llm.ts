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

export function parseList<T>(text: string): T[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface Turn {
  text: string;
  calls: ToolCall[];
  raw: unknown;
  neurons: number;
}

export interface Tool {
  name: string;
  description: string;
  parameters: object;
}

export async function converse(ai: Ai, messages: unknown[], tools: Tool[], maxTokens: number, model = STRONG_MODEL): Promise<Turn> {
  const res = (await ai.run(model as never, {
    messages,
    tools: tools.map((t) => ({ type: "function", function: t })),
    max_tokens: maxTokens,
    temperature: 0.1,
    ...(OPTIONS[model] ?? {})
  } as never)) as {
    choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
    usage?: { neurons?: number; prompt_tokens?: number; completion_tokens?: number };
  };
  const message = res.choices?.[0]?.message ?? {};
  const calls = (message.tool_calls ?? []).map((c): ToolCall => {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(c.function.arguments || "{}") as Record<string, unknown>;
    } catch {}
    return { id: c.id, name: c.function.name, args };
  });
  const [inRate, outRate] = RATE[model] ?? [30000, 60000];
  return {
    text: (message.content ?? "").trim(),
    calls,
    raw: { role: "assistant", content: message.content ?? "", tool_calls: message.tool_calls },
    neurons: res.usage?.neurons ?? ((res.usage?.prompt_tokens ?? 1500) * inRate + (res.usage?.completion_tokens ?? 200) * outRate) / 1e6
  };
}
