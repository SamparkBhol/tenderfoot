import { STRONG_MODEL, chat, parseJson } from "../ai/llm";
import { clip } from "../lib/util";
import type { Notice } from "../model";

export interface Brief {
  what: string;
  who: string;
  needs: string[];
  watch: string;
}

const SYSTEM =
  'You explain a public tender or grant notice to a small company in plain English. Reply with JSON only: {"what": string, "who": string, "needs": string[], "watch": string}. what is one sentence on what is being bought or funded. who is one sentence on who is buying and where. needs lists up to 4 short things a bidder must have or do, only if the notice states them. watch is one short caution, or an empty string. Use only what the notice says.';

export async function writeBrief(ai: Ai, n: Notice): Promise<{ brief: Brief | null; neurons: number }> {
  const facts = [
    `Title: ${n.title}`,
    n.label ? `Category: ${n.label}` : "",
    `Buyer: ${n.buyer} (${n.city ? n.city + ", " : ""}${n.country})`,
    n.deadline ? `Deadline: ${n.deadline}` : "",
    n.amount ? `Estimated value: ${Math.round(n.amount)} ${n.currency}` : "",
    n.procedure ? `Procedure: ${n.procedure}` : "",
    `Description: ${n.summary}`
  ].filter(Boolean);
  const reply = await chat(ai, SYSTEM, facts.join("\n"), 700, STRONG_MODEL);
  const raw = parseJson<Partial<Brief>>(reply.text);
  if (!raw || typeof raw.what !== "string" || !raw.what.trim()) return { brief: null, neurons: reply.neurons };
  return {
    brief: {
      what: clip(raw.what, 320),
      who: clip(typeof raw.who === "string" ? raw.who : "", 240),
      needs: Array.isArray(raw.needs) ? raw.needs.filter((x) => typeof x === "string").map((x) => clip(x, 160)).slice(0, 4) : [],
      watch: clip(typeof raw.watch === "string" ? raw.watch : "", 200)
    },
    neurons: reply.neurons
  };
}

const TRANSLATE =
  "You translate public procurement notice titles into plain English. Keep names, numbers and codes as they are. Reply with a JSON array of strings only, one per numbered input line, in the same order.";

export async function translateTitles(
  ai: Ai,
  titles: string[],
  model = STRONG_MODEL,
  extra?: Record<string, unknown>
): Promise<{ out: (string | null)[]; neurons: number; raw?: string }> {
  const user = titles.map((t, i) => `${i + 1}. ${clip(t, 220)}`).join("\n");
  const reply = await chat(ai, TRANSLATE, user, 300 + titles.length * 90, model, extra);
  const start = reply.text.indexOf("[");
  const end = reply.text.lastIndexOf("]");
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(reply.text.slice(start, end + 1));
  } catch {}
  const ok = Array.isArray(parsed) && parsed.length === titles.length;
  return {
    out: titles.map((_, i) => (ok && typeof (parsed as unknown[])[i] === "string" ? clip((parsed as string[])[i], 300) : null)),
    neurons: reply.neurons,
    raw: ok ? undefined : reply.text.slice(0, 300)
  };
}
