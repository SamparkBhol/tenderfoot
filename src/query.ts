import type { LiveFilter } from "./index/live";
import { REGIONS, countryIndex } from "./lib/geo";
import { today } from "./lib/util";
import { KINDS, type Kind } from "./model";

export interface SearchInput {
  q?: string;
  countries?: string[];
  divisions?: number[];
  kind?: Kind;
  minValue?: number;
  maxValue?: number;
  days?: number;
  fresh?: number;
  sme?: boolean;
  limit?: number;
}

export function buildFilter(input: SearchInput): LiveFilter {
  const day = today();
  const f: LiveFilter = { from: day };
  if (input.days && input.days > 0) f.until = day + input.days;
  if (input.fresh && input.fresh > 0) f.since = day - input.fresh;
  if (input.kind && KINDS.includes(input.kind)) f.kind = KINDS.indexOf(input.kind);
  if (input.countries?.length) {
    f.countries = new Uint8Array(256);
    for (const c of input.countries) f.countries[countryIndex(c)] = 1;
    f.countries[0] = 0;
  }
  if (input.divisions?.length) {
    f.divisions = new Uint8Array(100);
    for (const d of input.divisions) if (d > 0 && d < 100) f.divisions[d] = 1;
  }
  if (input.minValue && input.minValue > 0) f.minValue = input.minValue;
  if (input.maxValue && input.maxValue > 0) f.maxValue = input.maxValue;
  if (input.sme) f.sme = true;
  return f;
}

export function parseSearch(q: Record<string, string | undefined>): SearchInput {
  const n = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const csv = (v: string | undefined) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);
  return {
    q: q.q?.trim().slice(0, 600) || undefined,
    countries: REGIONS[q.region ?? ""] ?? csv(q.country)?.slice(0, 60),
    divisions: csv(q.cpv)?.map(Number).filter((d) => Number.isInteger(d)).slice(0, 45),
    kind: KINDS.includes(q.kind as Kind) ? (q.kind as Kind) : undefined,
    minValue: n(q.min),
    maxValue: n(q.max),
    days: n(q.days),
    fresh: n(q.fresh),
    sme: q.sme === "1" || q.sme === "true",
    limit: Math.max(1, Math.min(50, n(q.limit) ?? 20))
  };
}

const STOP = new Set(["the", "and", "for", "with", "from", "that", "this", "des", "der", "die", "und", "les", "pour"]);

export function queryTerms(q: string): string[] {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(words)].slice(0, 8);
}

export function termBoost(terms: string[], item: { title: string; titleEn?: string; label?: string; summary: string }): number {
  if (!terms.length) return 0;
  const head = `${item.titleEn ?? ""} ${item.title} ${item.label ?? ""}`.toLowerCase();
  const body = item.summary.toLowerCase();
  let hits = 0;
  for (const t of terms) hits += head.includes(t) ? 2 : body.includes(t) ? 1 : 0;
  return (0.06 * hits) / (2 * terms.length);
}
