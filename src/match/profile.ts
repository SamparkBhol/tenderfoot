import { chat, parseJson } from "../ai/llm";
import { clip } from "../lib/util";
import type { SiteText } from "./site";

export interface Prefs {
  countries?: string[];
  kind?: "tender" | "grant";
  minValue?: number;
  maxValue?: number;
}

export interface Profile {
  id: string;
  url?: string;
  name: string;
  summary: string;
  offers: string[];
  sectors: string[];
  prefs: Prefs;
  created: number;
}

export type Draft = Pick<Profile, "name" | "summary" | "offers" | "sectors">;

const SYSTEM =
  'You read text from a company website and describe what the company sells. Reply with JSON only, in English: {"name": string, "summary": string, "offers": string[], "sectors": string[]}. summary is two plain sentences on what the company provides and for whom. offers lists up to 8 things a public buyer could purchase from it, each described by what it does in a few words, never by a brand or product name alone. sectors lists up to 5 customer sectors. Use only what the text says.';

const strings = (v: unknown, max: number, len: number): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => clip(x, len)).filter(Boolean).slice(0, max) : [];

export function cleanDraft(input: Partial<Draft>): Draft {
  return {
    name: clip(typeof input.name === "string" ? input.name : "", 80),
    summary: clip(typeof input.summary === "string" ? input.summary : "", 700),
    offers: strings(input.offers, 10, 90),
    sectors: strings(input.sectors, 6, 60)
  };
}

export async function draftFromSite(ai: Ai, site: SiteText): Promise<{ draft: Draft; neurons: number }> {
  const host = new URL(site.url).hostname.replace(/^www\./, "");
  const user = `Website: ${host}\nTitle: ${site.title}\nDescription: ${site.description}\nText:\n${site.text}`;
  const reply = await chat(ai, SYSTEM, user, 420);
  const parsed = parseJson<Partial<Draft>>(reply.text);
  const draft = cleanDraft(parsed ?? {});
  if (!draft.name) draft.name = clip(site.title.split(/[|–—:-]/)[0] || host, 80);
  if (!draft.summary) draft.summary = clip(site.description || site.text, 500);
  return { draft, neurons: reply.neurons };
}

export function profileText(p: Draft): string {
  return [p.summary, p.offers.join(", "), p.sectors.join(", ")].filter(Boolean).join(". ");
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
