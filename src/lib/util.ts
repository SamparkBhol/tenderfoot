const EPOCH = Date.UTC(2020, 0, 1);
const DAY = 86400000;

export function hash32(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function hash53(s: string): number {
  return (hash32(s) & 0x1fffff) * 4294967296 + hash32(s, 0x9747b28c);
}

export function dayOf(iso: string | undefined | null): number {
  if (!iso) return 0;
  const t = Date.parse(iso.slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.min(65535, Math.round((t - EPOCH) / DAY)));
}

export function isoOf(day: number): string {
  return new Date(EPOCH + day * DAY).toISOString().slice(0, 10);
}

export function ymd(day: number): string {
  return isoOf(day).replaceAll("-", "");
}

export function today(): number {
  return Math.floor((Date.now() - EPOCH) / DAY);
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…";
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function num(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
}
