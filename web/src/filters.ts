import { EU } from "./format";

export interface Filters {
  region: "all" | "eu" | "uk" | "us";
  kind: "all" | "tender" | "grant";
  size: "any" | "small" | "mid" | "large";
  within: "any" | "14" | "30" | "90";
  sme: boolean;
}

export const NO_FILTERS: Filters = { region: "all", kind: "all", size: "any", within: "any", sme: false };

export function readFilters(search: string): Filters {
  const q = new URLSearchParams(search);
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T =>
    allowed.includes(q.get(key) as T) ? (q.get(key) as T) : fallback;
  return {
    region: pick("region", ["all", "eu", "uk", "us"] as const, "all"),
    kind: pick("kind", ["all", "tender", "grant"] as const, "all"),
    size: pick("size", ["any", "small", "mid", "large"] as const, "any"),
    within: pick("within", ["any", "14", "30", "90"] as const, "any"),
    sme: q.get("sme") === "1"
  };
}

export function writeFilters(f: Filters, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams(extra);
  if (f.region !== "all") q.set("region", f.region);
  if (f.kind !== "all") q.set("kind", f.kind);
  if (f.size !== "any") q.set("size", f.size);
  if (f.within !== "any") q.set("within", f.within);
  if (f.sme) q.set("sme", "1");
  return q.toString();
}

export function apiQuery(f: Filters, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams(extra);
  if (f.region === "eu") q.set("country", EU);
  if (f.region === "uk") q.set("country", "GB");
  if (f.region === "us") q.set("country", "US");
  if (f.kind !== "all") q.set("kind", f.kind);
  if (f.size === "small") q.set("max", "100000");
  if (f.size === "mid") {
    q.set("min", "100000");
    q.set("max", "1000000");
  }
  if (f.size === "large") q.set("min", "1000000");
  if (f.within !== "any") q.set("days", f.within);
  if (f.sme) q.set("sme", "1");
  return q.toString();
}
