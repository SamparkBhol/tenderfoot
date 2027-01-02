import type { AwardRec } from "../index/awards";
import { countryCode, countryIndex } from "../lib/geo";
import { clip, dayOf, hash32, isoOf, num, ymd } from "../lib/util";
import type { Notice } from "../model";
import { type Rates, toEur } from "./fx";

const API = "https://api.ted.europa.eu/v3/notices/search";
export const TED_PAGE = 250;
export const TED_WINDOW = 15000;

const NOTICE_FIELDS = [
  "publication-number", "publication-date", "notice-title", "title-proc", "description-proc", "title-lot",
  "description-lot", "buyer-name", "buyer-country", "buyer-city", "classification-cpv", "main-classification-proc",
  "deadline-receipt-tender-date-lot", "deadline-receipt-request-date-lot", "estimated-value-proc",
  "estimated-value-cur-proc", "estimated-value-lot", "estimated-value-cur-lot", "procedure-type",
  "contract-nature-main-proc", "procedure-identifier", "document-url-lot", "sme-lot"
];

const AWARD_FIELDS = [
  "publication-number", "publication-date", "notice-title", "title-proc", "description-proc", "title-lot",
  "buyer-name", "buyer-country", "main-classification-proc", "classification-cpv", "winner-identifier",
  "winner-country", "winner-name", "winner-size", "result-value-notice", "result-value-cur-notice",
  "tender-value", "tender-value-cur", "received-submissions-type-code", "received-submissions-type-val"
];

export interface TedPage {
  total: number;
  notices: Record<string, unknown>[];
}

export interface AwardDraft {
  rec: Omit<AwardRec, "code">;
  title: string;
  body: string;
}

async function search(query: string, fields: string[], page: number): Promise<TedPage> {
  const res = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query, fields, page, limit: TED_PAGE })
  });
  if (!res.ok) throw new Error(`ted ${res.status} ${clip(await res.text(), 160)}`);
  const data = (await res.json()) as { totalNoticeCount?: number; notices?: Record<string, unknown>[] };
  return { total: data.totalNoticeCount ?? 0, notices: data.notices ?? [] };
}

export function liveQuery(from: number, to: number, openFrom: number): string {
  return `form-type=competition AND publication-date>=${ymd(from)} AND publication-date<=${ymd(to)} AND (deadline-receipt-tender-date-lot>=${ymd(openFrom)} OR deadline-receipt-request-date-lot>=${ymd(openFrom)})`;
}

export function awardQuery(from: number, to: number): string {
  return `form-type=result AND publication-date>=${ymd(from)} AND publication-date<=${ymd(to)}`;
}

export interface AwardInfo {
  pub: string;
  title: string;
  buyer: string;
  winners: string[];
}

export async function fetchByNumbers(pubs: string[]): Promise<Map<string, AwardInfo>> {
  const out = new Map<string, AwardInfo>();
  if (!pubs.length) return out;
  const ask = () =>
    search(`publication-number IN (${pubs.join(" ")})`, ["publication-number", "title-proc", "title-lot", "notice-title", "buyer-name", "winner-name"], 1);
  const page = await ask().catch(async () => {
    await new Promise((r) => setTimeout(r, 1500));
    return ask();
  });
  for (const raw of page.notices) {
    const pub = String(raw["publication-number"] ?? "");
    const eng = (raw["notice-title"] as Record<string, string> | undefined)?.eng ?? "";
    out.set(pub, {
      pub,
      title: clip(eng.split(" – ").slice(1).join(" – ") || text(raw["title-proc"]).text || text(raw["title-lot"]).text, 260),
      buyer: clip(text(raw["buyer-name"]).text, 140),
      winners: [...new Set(list(raw["winner-name"]))].slice(0, 4).map((w) => clip(w, 90))
    });
  }
  return out;
}

export const fetchLive = (from: number, to: number, openFrom: number, page: number) =>
  search(liveQuery(from, to, openFrom), NOTICE_FIELDS, page);

export const fetchAwards = (from: number, to: number, page: number) => search(awardQuery(from, to), AWARD_FIELDS, page);

function list(v: unknown): string[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v.flatMap(list);
  if (typeof v === "object") return Object.values(v as object).flatMap(list);
  return [String(v)];
}

function text(v: unknown): { text: string; lang: string } {
  if (v == null) return { text: "", lang: "" };
  if (typeof v === "string") return { text: v, lang: "" };
  if (Array.isArray(v)) return { text: list(v)[0] ?? "", lang: "" };
  const o = v as Record<string, unknown>;
  const lang = "eng" in o ? "eng" : Object.keys(o)[0] ?? "";
  return { text: list(o[lang])[0] ?? "", lang };
}

function label(raw: Record<string, unknown>): string {
  const eng = (raw["notice-title"] as Record<string, string> | undefined)?.eng;
  if (!eng) return "";
  const parts = eng.split(" – ");
  return parts.length >= 3 ? parts[1].trim() : "";
}

function pickDeadline(raw: Record<string, unknown>, day: number): string | undefined {
  const days = [...list(raw["deadline-receipt-tender-date-lot"]), ...list(raw["deadline-receipt-request-date-lot"])]
    .map((d) => dayOf(d))
    .filter((d) => d > 0)
    .sort((a, b) => a - b);
  if (!days.length) return undefined;
  return isoOf(days.find((d) => d >= day) ?? days[days.length - 1]);
}

function estimate(raw: Record<string, unknown>): { amount: number; currency: string } {
  const proc = num(raw["estimated-value-proc"]);
  if (proc > 100) return { amount: proc, currency: list(raw["estimated-value-cur-proc"])[0] ?? "EUR" };
  const lots = list(raw["estimated-value-lot"]).map(num).filter((x) => x > 100);
  const sum = lots.reduce((a, b) => a + b, 0);
  return { amount: sum, currency: list(raw["estimated-value-cur-lot"])[0] ?? "EUR" };
}

function cpvList(raw: Record<string, unknown>): string[] {
  const all = [...list(raw["main-classification-proc"]), ...list(raw["classification-cpv"])].filter((c) => /^\d{8}$/.test(c));
  return [...new Set(all)].slice(0, 6);
}

export function toNotice(raw: Record<string, unknown>, rates: Rates, day: number): Notice | null {
  const pub = String(raw["publication-number"] ?? "");
  const title = text(raw["title-proc"]).text ? text(raw["title-proc"]) : text(raw["title-lot"]);
  if (!pub || !title.text) return null;
  const description = text(raw["description-proc"]).text || text(raw["description-lot"]).text;
  const est = estimate(raw);
  const value = toEur(est.amount, est.currency, rates);
  const proc = String(raw["procedure-identifier"] ?? pub);
  return {
    key: `ted:${proc}`,
    source: "ted",
    kind: "tender",
    title: clip(title.text, 300),
    label: label(raw) || undefined,
    lang: title.lang,
    summary: clip(description, 1500),
    buyer: clip(text(raw["buyer-name"]).text, 160),
    country: countryCode(countryIndex(list(raw["buyer-country"])[0])),
    city: clip(text(raw["buyer-city"]).text, 60) || undefined,
    cpv: cpvList(raw),
    published: String(raw["publication-date"] ?? "").slice(0, 10),
    deadline: pickDeadline(raw, day),
    value: value > 0 ? Math.round(value) : undefined,
    amount: est.amount > 0 ? est.amount : undefined,
    currency: est.amount > 0 ? est.currency : undefined,
    procedure: raw["procedure-type"] ? String(raw["procedure-type"]) : undefined,
    nature: raw["contract-nature-main-proc"] ? String(raw["contract-nature-main-proc"]) : undefined,
    sme: list(raw["sme-lot"]).includes("true") || undefined,
    url: `https://ted.europa.eu/en/notice/-/detail/${pub}`,
    docs: list(raw["document-url-lot"])[0]
  };
}

const SIZES: Record<string, number> = { micro: 1, small: 2, medium: 3, sme: 2, large: 4 };

function tenderCount(raw: Record<string, unknown>): number {
  const codes = list(raw["received-submissions-type-code"]);
  const vals = list(raw["received-submissions-type-val"]).map(num);
  const totals = vals.filter((v, i) => codes[i] === "tenders" && v > 0);
  const pool = totals.length ? totals : vals.filter((v) => v > 0);
  if (!pool.length) return 0;
  pool.sort((a, b) => a - b);
  return Math.min(255, pool[pool.length >> 1]);
}

export function toAward(raw: Record<string, unknown>, rates: Rates): AwardDraft | null {
  const pub = String(raw["publication-number"] ?? "");
  const m = /^(\d+)-(\d{4})$/.exec(pub);
  const title = text(raw["title-proc"]).text || text(raw["title-lot"]).text;
  const ids = list(raw["winner-identifier"]);
  const countries = list(raw["winner-country"]);
  const names = list(raw["winner-name"]);
  if (!m || !title || (!ids.length && !names.length)) return null;
  const keys = ids.length
    ? ids.map((id, i) => `${countries[i] ?? countries[0] ?? ""}:${id.replace(/[^0-9a-z]/gi, "").toLowerCase()}`)
    : names.map((n) => `n:${n.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`);
  const winners = [...new Set(keys.map((k) => hash32(k) || 1))].slice(0, 3);
  const sizes = list(raw["winner-size"]).map((s) => SIZES[s] ?? 0).filter(Boolean);
  const size = sizes.length ? sizes.sort((a, b) => a - b)[sizes.length >> 1] : 0;
  const total = num(raw["result-value-notice"]);
  const lots = list(raw["tender-value"]).map(num).filter((x) => x > 100);
  const amount = total > 100 ? total : lots.reduce((a, b) => a + b, 0);
  const currency = total > 100 ? list(raw["result-value-cur-notice"])[0] : list(raw["tender-value-cur"])[0];
  const cpv = cpvList(raw)[0];
  return {
    rec: {
      pub: Number(m[1]),
      year: Number(m[2]),
      date: dayOf(String(raw["publication-date"] ?? "")),
      cpv: cpv ? Number(cpv) : 0,
      value: toEur(amount, currency, rates),
      winners,
      buyer: hash32(text(raw["buyer-name"]).text.toLowerCase()),
      country: countryIndex(list(raw["buyer-country"])[0]),
      size,
      bids: tenderCount(raw),
      source: 0
    },
    title,
    body: text(raw["description-proc"]).text
  };
}
