import { DIM, normalise } from "../index/quant";
import { chunk, clip } from "../lib/util";

export const EMBED_MODEL = "@cf/google/embeddinggemma-2";
const BATCH = 48;

export interface Embedded {
  vectors: Float32Array[];
  neurons: number;
}

export function docText(title: string, body: string): string {
  return `title: ${clip(title, 300) || "none"} | text: ${clip(body, 1400)}`;
}

export function queryText(query: string): string {
  return `task: search result | query: ${clip(query, 1400)}`;
}

export async function embed(ai: Ai, inputs: string[]): Promise<Embedded> {
  const vectors: Float32Array[] = [];
  let neurons = 0;
  for (const part of chunk(inputs, BATCH)) {
    const res = (await ai.run(EMBED_MODEL as never, { input: part, dimensions: DIM } as never)) as {
      data?: { embedding: number[] }[];
      usage?: { neurons?: number; prompt_tokens?: number };
    };
    if (!res.data || res.data.length !== part.length) throw new Error("embedding response mismatch");
    for (const row of res.data) vectors.push(normalise(row.embedding));
    neurons += res.usage?.neurons ?? ((res.usage?.prompt_tokens ?? 0) * 154) / 1e6;
  }
  return { vectors, neurons };
}
