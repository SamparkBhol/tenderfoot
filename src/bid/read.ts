import { STRONG_MODEL, chat, parseList } from "../ai/llm";
import { quoted } from "../agent/analyst";
import { clip } from "../lib/util";
import type { Chunk } from "./chunks";
import type { Criterion, Need, NeedKind } from "./types";

export const ANCHORS = [
  "The bidder must provide the following in its tender",
  "Describe how you will deliver the service, your method, team and plan",
  "Minimum requirement for bidders, such as certificates, turnover, insurance or experience",
  "Provide references for similar contracts delivered in recent years",
  "Award criteria, weighting and points for quality and price",
  "Response must not exceed a number of pages or words",
  "Forms and declarations to complete, sign and return with the bid",
  "How and when to submit the tender, format, language and deadline"
];

const KINDS: NeedKind[] = ["answer", "proof", "form", "rule"];

const SYSTEM = `You read passages from tender documents and list everything the bidder has to do for its bid. Reply with one JSON array only:
[{"passage": number, "kind": "answer"|"proof"|"form"|"rule"|"criterion", "need": string, "quote": string, "limit": number, "weight": string}]
kind answer: the bidder must describe, explain or propose something in writing.
kind proof: the bidder must show something it has, such as a certificate, turnover, insurance, staff or past projects.
kind form: a form, declaration or document to fill in and return.
kind rule: an instruction on how the bid is put together or sent, such as length, language, format or deadline.
kind criterion: something the buyer scores bids on. Put the points or percentage in weight.
need: one short plain English sentence that says what to do.
quote: the exact words from the passage that say so, copied unchanged in the original language, at most 30 words.
limit: the word limit if the passage gives one for this answer, otherwise 0.
Skip background, definitions, duties that only apply after the contract is signed, and grounds for exclusion that apply to everyone. If a passage asks for nothing, leave it out.`;

interface Row {
  passage?: unknown;
  kind?: unknown;
  need?: unknown;
  quote?: unknown;
  limit?: unknown;
  weight?: unknown;
}

export interface Batch {
  needs: Omit<Need, "id">[];
  criteria: Criterion[];
  dropped: number;
  neurons: number;
}

export async function readBatch(ai: Ai, title: string, chunks: Chunk[]): Promise<Batch> {
  const user = `Tender: ${title}\n\n${chunks.map((c, i) => `Passage ${i + 1}\n${c.text}`).join("\n\n")}`;
  const reply = await chat(ai, SYSTEM, user, 3000, STRONG_MODEL);
  return { ...sortRows(parseList<Row>(reply.text), chunks), neurons: reply.neurons };
}

export function sortRows(rows: Row[], chunks: Chunk[]): Omit<Batch, "neurons"> {
  const needs: Omit<Need, "id">[] = [];
  const criteria: Criterion[] = [];
  let dropped = 0;
  for (const r of rows) {
    const quote = typeof r.quote === "string" ? r.quote : "";
    const need = typeof r.need === "string" ? r.need : "";
    if (!quote || !need) continue;
    const named = chunks[Number(r.passage) - 1];
    const home = named && quoted(quote, named.text) ? named : chunks.find((c) => quoted(quote, c.text));
    if (!home) {
      dropped++;
      continue;
    }
    const at = { quote: clip(quote, 320), doc: home.doc, page: home.page };
    if (r.kind === "criterion") criteria.push({ name: clip(need, 160), weight: typeof r.weight === "string" && r.weight.trim() ? clip(r.weight, 40) : undefined, ...at });
    else if (KINDS.includes(r.kind as NeedKind)) {
      const limit = Number(r.limit);
      needs.push({ kind: r.kind as NeedKind, need: clip(need, 260), limit: limit >= 30 && limit <= 20000 ? Math.round(limit) : undefined, ...at });
    }
  }
  return { needs, criteria, dropped };
}

const bag = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));

export function alike(a: string, b: string): number {
  const x = bag(a);
  const y = bag(b);
  if (!x.size || !y.size) return 0;
  let hit = 0;
  for (const w of x) if (y.has(w)) hit++;
  return hit / Math.min(x.size, y.size);
}

export function mergeNeeds(list: Omit<Need, "id">[]): Need[] {
  const kept: Omit<Need, "id">[] = [];
  for (const n of list) {
    const twin = kept.find((k) => k.kind === n.kind && (k.quote === n.quote || (alike(k.need, n.need) >= 0.8 && alike(n.need, k.need) >= 0.6)));
    if (!twin) kept.push(n);
    else if (!twin.limit && n.limit) twin.limit = n.limit;
  }
  const order: Record<NeedKind, number> = { proof: 0, answer: 1, form: 2, rule: 3 };
  return kept.sort((a, b) => order[a.kind] - order[b.kind] || a.doc.localeCompare(b.doc) || a.page - b.page).map((n, i) => ({ id: i + 1, ...n }));
}
