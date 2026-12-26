import { clip, num } from "../lib/util";
import type { Notice } from "../model";
import { type Rates, toEur } from "./fx";

const API = "https://api.grants.gov/v1/api";
export const GRANTS_PAGE = 25;

export interface GrantHit {
  id: string;
  title: string;
  agency: string;
  openDate: string;
  closeDate: string;
}

interface Described {
  id?: string;
  description?: string;
}

interface Detail {
  opportunityTitle?: string;
  synopsis?: Record<string, unknown>;
  forecast?: Record<string, unknown>;
}

async function post<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`grants ${res.status}`);
  const data = (await res.json()) as { errorcode?: number; msg?: string; data?: T };
  if (data.errorcode || !data.data) throw new Error(`grants ${clip(data.msg ?? "empty", 100)}`);
  return data.data;
}

export async function searchGrants(start: number): Promise<{ total: number; hits: GrantHit[] }> {
  const data = await post<{ hitCount: number; oppHits: GrantHit[] }>("search2", {
    rows: GRANTS_PAGE,
    startRecordNum: start,
    oppStatuses: "posted|forecasted"
  });
  return { total: data.hitCount ?? 0, hits: data.oppHits ?? [] };
}

const iso = (us: string | undefined): string | undefined => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(us ?? "");
  return m ? `${m[3]}-${m[1]}-${m[2]}` : undefined;
};

const plain = (html: unknown): string =>
  String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, "-")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&[a-z]+;/g, " ");

const names = (v: unknown): string[] => (Array.isArray(v) ? (v as Described[]).map((x) => x.description ?? "").filter(Boolean) : []);

export async function grantNotice(hit: GrantHit, rates: Rates): Promise<Notice | null> {
  const detail = await post<Detail>("fetchOpportunity", { opportunityId: Number(hit.id) });
  const s = detail.synopsis ?? detail.forecast ?? {};
  const types = Array.isArray(s.applicantTypes) ? (s.applicantTypes as Described[]) : [];
  const eligible = names(types).map((t) => t.replace(/\s*\(.*$/, ""));
  const text = plain(s.synopsisDesc ?? s.forecastDesc);
  const ceiling = num(s.awardCeiling) || num(s.estimatedFunding);
  const value = toEur(ceiling, "USD", rates);
  const title = detail.opportunityTitle ?? hit.title;
  if (!title) return null;
  return {
    key: `grants:${hit.id}`,
    source: "grants",
    kind: "grant",
    title: clip(plain(title), 300),
    label: names(s.fundingActivityCategories).join(", ") || undefined,
    lang: "eng",
    summary: clip([text, eligible.length ? `Who can apply: ${eligible.join("; ")}.` : ""].filter(Boolean).join(" "), 1500),
    buyer: clip(String(s.agencyName ?? hit.agency ?? ""), 160),
    country: "US",
    cpv: [],
    published: iso(hit.openDate) ?? new Date().toISOString().slice(0, 10),
    deadline: iso(hit.closeDate),
    value: value > 100 ? Math.round(value) : undefined,
    amount: ceiling > 100 ? ceiling : undefined,
    currency: ceiling > 100 ? "USD" : undefined,
    procedure: names(s.fundingInstruments).join(", ") || undefined,
    sme: types.some((t) => t.id === "23") || undefined,
    url: `https://www.grants.gov/search-results-detail/${hit.id}`
  };
}
