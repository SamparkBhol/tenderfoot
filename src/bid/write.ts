import { QUICK } from "../ai/judge";
import { STRONG_MODEL, chat } from "../ai/llm";
import { clip } from "../lib/util";
import type { Need, Sentence, Source } from "./types";

const SYSTEM = `You write one answer in a public tender for the bidding company, in clear plain English, in the first person plural.
You may only state facts about the company that appear in the numbered evidence. After every sentence that states such a fact, add its number in square brackets, like [2].
Never invent names, numbers, dates, clients, certificates or results, and never repeat the buyer's minimum as if the company already meets it. Say only what the evidence says. When the buyer asks for proof, first state the closest thing the evidence does show, with its number, even if it falls short. Then, for anything not covered, write a separate sentence that starts with MISSING: and says exactly what the company has to add.
Never tell the buyer that the company lacks something or that evidence is missing, except in a MISSING: sentence.
You may describe how the work will be done in general terms without a number, as a plan, not as something already done.
Answer the requirement directly. No headings, no lists, no marketing words.`;

const PROPER = /\b[A-ZÀ-Þ][\p{L}\p{N}&.-]+(?:\s+[A-ZÀ-Þ][\p{L}\p{N}&.-]+)*/gu;
const NUMBER = /\d{1,3}(?:[ \u00a0]\d{3})+(?!\d)|\d+(?:[.,]\d+)*\s?%?/g;
const COMMON = new Set(
  "We Our The This These It In For With As To On At By From And If When Each All Any Every During After Before Once Where While Their They There Both First Second Finally Through Under Using Within Without Based Upon Should Would Will Can May Missing MISSING Tenderfoot English".split(" ")
);

const SPELLED: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15",
  sixteen: "16", seventeen: "17", eighteen: "18", nineteen: "19", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70", eighty: "80", ninety: "90", hundred: "100", thousand: "1000"
};
const SPELLED_RE = new RegExp(`\\b(?:${Object.keys(SPELLED).join("|")})\\b`, "gi");
const PLAN = /\b(?:will|would|shall|plan to|propose|intend|can)\b/i;
const LACKS = /\b(?:we (?:do not|don't|cannot|can't|lack|are unable)|(?:the )?(?:evidence|proof) (?:does not|doesn't|is missing))\b/i;
const unspell = (s: string) => s.replace(SPELLED_RE, (w) => SPELLED[w.toLowerCase()]);

const flat = (s: string) => s.toLowerCase().replace(/[\s,]+/g, " ");
const digits = (s: string) => s.replace(/[^\d]/g, "");

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .replace(/([.!?])\s*((?:\[\d+\]\s*)+)/g, " $2$1 ")
    .split(/(?<=[.!?])\s+(?=[A-ZÀ-Þ"“(M])/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

export interface Context {
  names: string;
  request: string;
}

export function checkSentence(raw: string, sources: Source[], context: Context): Sentence {
  const proof = [...new Set([...raw.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))].filter((n) => sources.some((s) => s.id === n));
  const text = raw.replace(/\s*\[\d+\]/g, "").replace(/\s*—\s*/g, ", ").replace(/[‑–]/g, "-").replace(/\s+([.,;!?])/g, "$1").trim();
  if (/^MISSING\b/i.test(text)) return { text: text.replace(/^MISSING:?\s*/i, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase()), proof: [], state: "missing" };
  if (LACKS.test(text)) return { text, proof: [], state: "missing" };
  const cited = sources.filter((s) => proof.includes(s.id)).map((s) => s.text).join(" ");
  const plan = PLAN.test(text);
  const names = flat(`${cited} ${context.names} ${context.request}`);
  const numbers = ` ${(unspell(`${cited} ${context.names} ${plan ? context.request : ""}`).match(NUMBER) ?? []).map(digits).join(" ")} `;
  const loose: string[] = [];
  for (const n of unspell(text).match(NUMBER) ?? []) if (digits(n) && !numbers.includes(` ${digits(n)} `)) loose.push(n.trim());
  const body = text.replace(/^[“"(]*\p{L}+/u, (w) => w.toLowerCase());
  for (const found of body.match(PROPER) ?? []) {
    const p = found.replace(/[.&-]+$/, "");
    const words = p.split(/\s+/).filter((w) => !COMMON.has(w) && w.length > 2);
    if (words.length && !names.includes(flat(words.join(" "))) && !words.every((w) => names.includes(flat(w)))) loose.push(p);
  }
  if (loose.length) return { text, proof, state: "open", why: `Not found in your proof: ${[...new Set(loose)].slice(0, 3).join(", ")}` };
  if (proof.length) return { text, proof, state: "proven" };
  if (/\b(we|our)\b.*\b(have|has|had|hold|delivered|completed|achieved|won|served|operate|employ|are certified|is certified|supplied|built)\b/i.test(text) && !/^\W*we will\b/i.test(text))
    return { text, proof, state: "open", why: "Says something about you without proof" };
  return { text, proof, state: "plain" };
}

const BACKED = {
  backed: {
    type: "score",
    instructions: "Compare the claim with the proof. Judge only what the proof itself says, not what is likely.",
    criteria: [
      "The proof does not say this, or says something different",
      "The proof says part of it, but the claim adds or stretches something, such as a longer time, a bigger size, a wider scope or a stronger result",
      "Everything the claim says about the company is stated in the proof"
    ]
  }
};

export async function backed(ai: Ai, claim: string, proof: string): Promise<{ score: number; neurons: number }> {
  const res = (await ai.run(QUICK as never, { model: QUICK.split("/").pop(), state: { claim, proof: clip(proof, 2600) }, questions: BACKED } as never)) as {
    answers?: { backed?: { score?: number } };
    usage?: { input_tokens?: number };
  };
  return { score: res.answers?.backed?.score ?? 0, neurons: ((res.usage?.input_tokens ?? 400) * 3455) / 1e6 };
}

export const BACKED_MIN = 1.6;

const tokens = (s: string) => new Set(unspell(s).toLowerCase().match(/[\p{L}]{4,}|\d+/gu) ?? []);

export function traceBack(raw: string, sources: Source[], context: Context): Sentence {
  const first = checkSentence(raw, sources, context);
  if (first.state !== "open") return first;
  const mine = tokens(first.text);
  const order = sources
    .filter((s) => !first.proof.includes(s.id))
    .map((s) => ({ id: s.id, hit: [...tokens(s.text)].filter((t) => mine.has(t)).length }))
    .filter((s) => s.hit >= 2)
    .sort((a, b) => b.hit - a.hit);
  for (const o of order) {
    const again = checkSentence(`${raw} [${o.id}]`, sources, context);
    if (again.state === "proven") return again;
  }
  return first;
}

async function confirm(ai: Ai, sentences: Sentence[], sources: Source[]): Promise<{ sentences: Sentence[]; neurons: number }> {
  let neurons = 0;
  const out = await Promise.all(
    sentences.map(async (s): Promise<Sentence> => {
      if (s.state !== "proven") return s;
      const proof = sources.filter((x) => s.proof.includes(x.id)).map((x) => `${x.title}: ${x.text}`).join("\n");
      const res = await backed(ai, s.text, proof).catch(() => null);
      neurons += res?.neurons ?? 0;
      if (!res) return { ...s, state: "open", why: "This claim could not be checked against its proof" };
      return res.score >= BACKED_MIN ? s : { ...s, state: "open", why: res.score < 0.75 ? "The proof does not say this" : res.score < 1.3 ? "This says more than the proof does" : "This may say more than the proof does" };
    })
  );
  return { sentences: out, neurons };
}

export async function draft(ai: Ai, need: Need, sources: Source[], names: string, company: string): Promise<{ sentences: Sentence[]; neurons: number }> {
  const words = Math.min(need.limit ?? (need.kind === "proof" ? 90 : 170), 320);
  const user = `Company: ${company}\nWhat the buyer asks for: ${need.need}\nThe buyer's own words: "${need.quote}"\n\nEvidence\n${sources.map((s) => `[${s.id}] ${s.title}: ${clip(s.text, 900)}`).join("\n") || "none"}\n\nWrite the answer in at most ${words} words.`;
  const reply = await chat(ai, SYSTEM, user, 1100, STRONG_MODEL);
  const context: Context = { names, request: `${need.need} ${need.quote}` };
  const checked = await confirm(ai, splitSentences(reply.text).map((s) => traceBack(s, sources, context)).slice(0, 24), sources);
  return { sentences: checked.sentences, neurons: reply.neurons + checked.neurons };
}

const MARK = {
  mark: {
    type: "score",
    instructions: "You are a strict public buyer scoring a bid. How well does the answer meet the request?",
    criteria: [
      "Does not answer the request",
      "Answers part of it, with important points missing",
      "Answers it, but stays general or lacks proof",
      "Answers it fully, with specific facts"
    ]
  }
};

export async function mark(ai: Ai, need: Need, text: string): Promise<{ score: number; neurons: number }> {
  const res = (await ai.run(QUICK as never, {
    model: QUICK.split("/").pop(),
    state: { request: need.need, buyer_words: need.quote, answer: clip(text, 2400) },
    questions: MARK
  } as never)) as { answers?: { mark?: { score?: number } }; usage?: { input_tokens?: number } };
  const score = res.answers?.mark?.score;
  if (typeof score !== "number") throw new Error("no mark");
  return { score: Math.round(score * 100) / 100, neurons: ((res.usage?.input_tokens ?? 700) * 3455) / 1e6 };
}
