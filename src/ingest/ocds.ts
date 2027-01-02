import { countryIndex } from "../lib/geo";
import { clip, dayOf, hash32, num } from "../lib/util";
import type { Notice } from "../model";
import { type Rates, toEur } from "./fx";
import type { AwardDraft } from "./ted";

export interface OcdsPage {
  releases: Release[];
  next?: string;
}

interface Party {
  id?: string;
  name?: string;
  roles?: string[];
  address?: { locality?: string };
  details?: { scale?: string };
}

interface Classification {
  scheme?: string;
  id?: string;
  description?: string;
}

export interface Release {
  ocid?: string;
  id?: string;
  date?: string;
  tag?: string[];
  buyer?: { id?: string; name?: string };
  parties?: Party[];
  tender?: {
    title?: string;
    description?: string;
    status?: string;
    value?: { amount?: number; currency?: string };
    tenderPeriod?: { endDate?: string };
    classification?: Classification;
    items?: { additionalClassifications?: Classification[] }[];
    procurementMethodDetails?: string;
    mainProcurementCategory?: string;
    suitability?: { sme?: boolean };
  };
  awards?: {
    value?: { amount?: number; currency?: string };
    suppliers?: { id?: string; name?: string }[];
    items?: { additionalClassifications?: Classification[] }[];
  }[];
}

export const FEEDS = {
  fts: {
    start: (from: string) => `https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages?limit=100&updatedFrom=${from}`,
    notice: (r: Release) => `https://www.find-tender.service.gov.uk/Notice/${r.id}`
  },
  cf: {
    start: (from: string) => `https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search?limit=100&stages=tender&publishedFrom=${from}Z`,
    notice: (r: Release) => `https://www.contractsfinder.service.gov.uk/Notice/${(r.id ?? "").slice(0, 36)}`
  },
  sco: {
    start: () => "",
    notice: (r: Release) => `https://www.publiccontractsscotland.gov.uk/search/show/search_view.aspx?ID=${(r.id ?? "").split("-").pop()}`
  }
};

export type FeedId = keyof typeof FEEDS;

export async function fetchOcds(url: string): Promise<OcdsPage> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`ocds ${res.status} ${clip(await res.text(), 120)}`);
  const data = (await res.json()) as { releases?: Release[]; links?: { next?: string } };
  return { releases: data.releases ?? [], next: data.links?.next };
}

function cpvs(r: Release): string[] {
  const all = [
    r.tender?.classification,
    ...(r.tender?.items ?? []).flatMap((i) => i.additionalClassifications ?? []),
    ...(r.awards ?? []).flatMap((a) => (a.items ?? []).flatMap((i) => i.additionalClassifications ?? []))
  ];
  const ids = all.filter((c) => c && c.scheme === "CPV" && /^\d{8}$/.test(c.id ?? "")).map((c) => c!.id!);
  return [...new Set(ids)].slice(0, 6);
}

export function ocdsNotice(feed: FeedId, r: Release, rates: Rates, day: number): Notice | null {
  const t = r.tender;
  const tags = r.tag ?? [];
  if (!t?.title || !r.ocid || !tags.some((x) => x.startsWith("tender"))) return null;
  const deadline = t.tenderPeriod?.endDate?.slice(0, 10);
  if (!deadline || dayOf(deadline) < day || (t.status && !["active", "planned"].includes(t.status))) return null;
  const amount = num(t.value?.amount);
  const value = toEur(amount, t.value?.currency ?? "GBP", rates);
  const buyer = r.parties?.find((p) => p.id === r.buyer?.id);
  return {
    key: `${feed}:${r.ocid}`,
    source: feed,
    kind: "tender",
    title: clip(t.title, 300),
    label: t.classification?.scheme === "CPV" ? t.classification.description : undefined,
    lang: "eng",
    summary: clip(t.description ?? "", 1500),
    buyer: clip(r.buyer?.name ?? "", 160),
    country: "GB",
    city: buyer?.address?.locality ? clip(buyer.address.locality, 60) : undefined,
    cpv: cpvs(r),
    published: (r.date ?? "").slice(0, 10),
    deadline,
    value: value > 100 ? Math.round(value) : undefined,
    amount: amount > 100 ? amount : undefined,
    currency: amount > 100 ? t.value?.currency ?? "GBP" : undefined,
    procedure: t.procurementMethodDetails ? clip(t.procurementMethodDetails, 80) : undefined,
    nature: t.mainProcurementCategory,
    sme: t.suitability?.sme || undefined,
    url: FEEDS[feed].notice(r)
  };
}

export function ocdsAward(r: Release, rates: Rates): AwardDraft | null {
  const m = /^(\d+)-(\d{4})$/.exec(r.id ?? "");
  const suppliers = (r.awards ?? []).flatMap((a) => a.suppliers ?? []);
  if (!m || !r.tender?.title || !(r.tag ?? []).includes("award") || !suppliers.length) return null;
  const winners = [...new Set(suppliers.map((s) => hash32(`GB:${(s.id ?? s.name ?? "").toLowerCase()}`) || 1))].slice(0, 3);
  const scales = (r.parties ?? []).filter((p) => p.roles?.includes("supplier")).map((p) => p.details?.scale);
  const size = scales.includes("sme") ? 2 : scales.includes("large") ? 4 : 0;
  const first = (r.awards ?? []).find((a) => num(a.value?.amount) > 100)?.value;
  const cpv = cpvs(r)[0];
  return {
    rec: {
      pub: Number(m[1]),
      year: Number(m[2]),
      date: dayOf(r.date),
      cpv: cpv ? Number(cpv) : 0,
      value: first ? toEur(num(first.amount), first.currency ?? "GBP", rates) : 0,
      winners,
      buyer: hash32((r.buyer?.name ?? "").toLowerCase()),
      country: countryIndex("GB"),
      size,
      bids: 0,
      source: 1
    },
    title: r.tender.title,
    body: r.tender.description ?? ""
  };
}

export async function fetchFtsAward(id: string): Promise<{ title: string; buyer: string; winners: string[] } | null> {
  const res = await fetch(`https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/${id}`, { headers: { accept: "application/json" } });
  if (!res.ok) return null;
  const r = ((await res.json()) as { releases?: Release[] }).releases?.[0];
  if (!r?.tender?.title) return null;
  return {
    title: clip(r.tender.title, 260),
    buyer: clip(r.buyer?.name ?? "", 140),
    winners: [...new Set((r.awards ?? []).flatMap((a) => a.suppliers ?? []).map((s) => s.name ?? ""))].filter(Boolean).slice(0, 4)
  };
}
