import { STRONG_MODEL, chat, parseJson } from "../ai/llm";
import { clip, hash32 } from "../lib/util";
import type { SiteText } from "./site";

export const OFFER_KINDS = ["software", "equipment", "service", "consulting", "works", "research"] as const;

export interface Offer {
  what: string;
  kind: string;
}

export interface Facts {
  country?: string;
  staff?: string;
  revenue?: string;
  founded?: string;
  certificates?: string;
  references?: string;
  languages?: string;
  insurance?: string;
  other?: string;
}

export const FACT_KEYS = ["country", "staff", "revenue", "founded", "certificates", "references", "languages", "insurance", "other"] as const;

export interface Prefs {
  countries?: string[];
  kind?: "tender" | "grant";
  minValue?: number;
  maxValue?: number;
}

export interface Draft {
  name: string;
  summary: string;
  offers: Offer[];
  sectors: string[];
  titles: string[];
  not: string[];
  facts: Facts;
}

export interface Profile extends Draft {
  id: string;
  url?: string;
  prefs: Prefs;
  created: number;
  watch: boolean;
  hints: Facts;
  scoutId?: number;
  scoutDay?: number;
  pending?: boolean;
}

const SYSTEM = `You read about a company and prepare it for public tender matching. Reply with JSON only, in English:
{"name": string, "summary": string, "offers": [{"what": string, "kind": "software"|"equipment"|"service"|"consulting"|"works"|"research"}], "sectors": string[], "titles": string[], "not": string[], "facts": {"country": string, "staff": string, "certificates": string, "references": string}}
summary: two plain sentences on what the company provides and for whom.
offers: up to 6 things a public buyer could purchase from it, described by function, never by brand name alone.
sectors: up to 5 kinds of customer.
titles: 6 short tender titles, as a public buyer would write them, for contracts this company could win on its own. Cover its different offers.
not: up to 5 things a careless reader could confuse with its work but that it does not sell.
facts: country where it is based, number of staff, certificates it holds, named customers. Leave a fact as an empty string unless the text states it.
Use only what the text supports.`;

const strings = (v: unknown, max: number, len: number): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => clip(x, len)).filter(Boolean).slice(0, max) : [];

function offers(v: unknown): Offer[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((o): Offer => {
      if (typeof o === "string") return { what: clip(o, 160), kind: "service" };
      const r = (o ?? {}) as Partial<Offer>;
      return { what: clip(String(r.what ?? ""), 160), kind: OFFER_KINDS.includes(r.kind as never) ? String(r.kind) : "service" };
    })
    .filter((o) => o.what.length > 2)
    .slice(0, 8);
}

export function cleanFacts(v: unknown): Facts {
  const out: Facts = {};
  if (!v || typeof v !== "object") return out;
  for (const k of FACT_KEYS) {
    const raw = (v as Record<string, unknown>)[k];
    const text = Array.isArray(raw) ? raw.filter((x) => typeof x === "string").join(", ") : typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
    const t = clip(text, 400);
    if (t && !/^(unknown|not (stated|given|specified|mentioned)|n\/a|none)$/i.test(t)) out[k] = t;
  }
  return out;
}

export function cleanDraft(input: Partial<Record<keyof Draft, unknown>>): Draft {
  return {
    name: clip(typeof input.name === "string" ? input.name : "", 80),
    summary: clip(typeof input.summary === "string" ? input.summary : "", 700),
    offers: offers(input.offers),
    sectors: strings(input.sectors, 6, 60),
    titles: strings(input.titles, 6, 140),
    not: strings(input.not, 6, 120),
    facts: cleanFacts(input.facts)
  };
}

export function normalise(p: Partial<Profile>): Profile {
  return {
    ...cleanDraft(p as never),
    id: p.id ?? "",
    url: p.url,
    prefs: p.prefs ?? {},
    created: p.created ?? Date.now(),
    watch: p.watch ?? true,
    hints: cleanFacts(p.hints),
    scoutId: p.scoutId,
    scoutDay: p.scoutDay,
    pending: p.pending
  };
}

async function draft(ai: Ai, user: string): Promise<{ draft: Draft | null; neurons: number }> {
  const reply = await chat(ai, SYSTEM, user, 1500, STRONG_MODEL);
  const parsed = parseJson<Record<keyof Draft, unknown>>(reply.text);
  return { draft: parsed ? cleanDraft(parsed) : null, neurons: reply.neurons };
}

export async function draftFromSite(ai: Ai, site: SiteText): Promise<{ draft: Draft; neurons: number }> {
  const host = new URL(site.url).hostname.replace(/^www\./, "");
  const res = await draft(ai, `Website: ${host}\nTitle: ${site.title}\nDescription: ${site.description}\nText:\n${site.text}`);
  const d = res.draft ?? cleanDraft({});
  if (!d.name) d.name = clip(site.title.split(/[|–—:-]/)[0] || host, 80);
  if (!d.summary) d.summary = clip(site.description || site.text, 500);
  return { draft: d, neurons: res.neurons };
}

export async function draftFromText(ai: Ai, name: string, text: string): Promise<{ draft: Draft; neurons: number }> {
  const res = await draft(ai, `Company name: ${name || "not given"}\nDescription written by the company:\n${clip(text, 2000)}`);
  const d = res.draft ?? cleanDraft({});
  d.name = name || d.name || "My company";
  d.summary = clip(text, 700);
  return { draft: d, neurons: res.neurons };
}

export function queryTexts(p: Draft): string[] {
  return [p.summary, ...p.titles, ...p.offers.map((o) => o.what)].filter((t) => t.length > 2).slice(0, 13);
}

export function revision(p: Draft): number {
  return hash32(JSON.stringify([p.summary, p.offers, p.titles, p.not]));
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
