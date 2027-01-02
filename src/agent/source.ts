import { clip } from "../lib/util";
import { plain } from "../ingest/open";
import type { Notice } from "../model";

export interface Passage {
  head: string;
  text: string;
}

export interface FullNotice {
  passages: Passage[];
  questionsBy?: string;
  languages: string[];
  submitUrl?: string;
  docsUrl?: string;
  months?: number;
  official: boolean;
}

const LANGS: Record<string, string> = {
  BUL: "Bulgarian", CES: "Czech", DAN: "Danish", DEU: "German", ELL: "Greek", ENG: "English", EST: "Estonian", FIN: "Finnish",
  FRA: "French", GLE: "Irish", HRV: "Croatian", HUN: "Hungarian", ITA: "Italian", LAV: "Latvian", LIT: "Lithuanian", MLT: "Maltese",
  NLD: "Dutch", POL: "Polish", POR: "Portuguese", RON: "Romanian", SLK: "Slovak", SLV: "Slovenian", SPA: "Spanish", SWE: "Swedish",
  NOR: "Norwegian", NOB: "Norwegian", ISL: "Icelandic"
};

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

const strip = (x: string) => decode(x.replace(/<[^>]+>/g, " ")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

function blocks(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
}

const first = (xml: string, tag: string) => blocks(xml, tag)[0] ?? "";
const words = (xml: string) => [...blocks(xml, "Name"), ...blocks(xml, "Description")].map(strip).filter((t) => t.length > 3);

const CRITERION: Record<string, string> = {
  "slc-suit": "Right to trade",
  "slc-stand": "Financial standing",
  "slc-abil": "Ability and experience",
  "slc-sche": "Quality and environment schemes"
};

export function parseEforms(raw: string): FullNotice {
  const xml = raw.replace(/<(\/?)[A-Za-z0-9]+:/g, "<$1");
  const passages: Passage[] = [];
  const add = (head: string, text: string, max = 900) => {
    const t = clip(text, max);
    if (t.length > 8 && !passages.some((p) => p.text === t)) passages.push({ head, text: t });
  };
  const lots = blocks(xml, "ProcurementProjectLot");
  for (const c of blocks(xml, "SelectionCriteria")) {
    const code = strip(first(c, "TendererRequirementTypeCode") || first(c, "CriterionTypeCode"));
    const head = Object.entries(CRITERION).find(([k]) => code.startsWith(k))?.[1] ?? "What bidders must show";
    add(head, words(c).join(". "));
  }
  for (const c of blocks(xml, "SpecificTendererRequirement")) {
    const text = words(c).join(". ");
    if (text.length > 30) add("Special requirements and exclusions", text, 400);
  }
  for (const c of blocks(xml, "RequiredFinancialGuarantee")) add("Guarantee", words(c).join(". "));
  for (const c of blocks(xml, "ContractExecutionRequirement")) add("Contract conditions", words(c).join(". "), 500);
  for (const c of blocks(xml, "SubordinateAwardingCriterion")) {
    const weight = strip(first(c, "ParameterNumeric"));
    add("How bids are scored", [weight ? `${weight} points or percent` : "", ...words(c)].filter(Boolean).join(": "), 400);
  }
  lots.slice(0, 8).forEach((l, i) => {
    const project = first(l, "ProcurementProject");
    add(lots.length > 1 ? `Lot ${i + 1}` : "What is being bought", words(project).slice(0, 2).join(". "), 1400);
  });
  const ask = first(xml, "AdditionalInformationRequestPeriod");
  const period = first(xml, "PlannedPeriod");
  const duration = /<DurationMeasure[^>]*unitCode="([A-Z]+)"[^>]*>(\d+)</.exec(period);
  const factor: Record<string, number> = { MONTH: 1, YEAR: 12, DAY: 1 / 30, WEEK: 0.25 };
  const langs = blocks(xml, "TenderingTerms").flatMap((t) => blocks(t.replace(/<CallForTendersDocumentReference[\s\S]*?<\/CallForTendersDocumentReference>/g, ""), "Language"));
  return {
    passages,
    questionsBy: /(\d{4}-\d{2}-\d{2})/.exec(first(ask, "EndDate"))?.[1],
    languages: [...new Set(langs.map((l) => LANGS[strip(first(l, "ID")).toUpperCase()] ?? "").filter(Boolean))],
    submitUrl: /https?:\/\/\S+/.exec(strip(first(xml, "EndpointID")))?.[0],
    docsUrl: /https?:\/\/\S+/.exec(strip(first(first(xml, "CallForTendersDocumentReference"), "URI")))?.[0],
    months: duration ? Math.round(Number(duration[2]) * (factor[duration[1]] ?? 1)) || undefined : undefined,
    official: true
  };
}

const KEEP = /criteria|requirement|condition|description|terms|eligib|security|guarantee|fee|clause|rationale|minimum/i;

function collect(node: unknown, path: string, out: Passage[], depth = 0) {
  if (depth > 8 || out.length > 40 || node == null) return;
  if (typeof node === "string") {
    if (node.length > 25 && !/^https?:/.test(node) && KEEP.test(path)) {
      const head = path.split(".").filter((p) => !/^\d+$/.test(p)).slice(-2).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      const text = clip(strip(node), 900);
      if (!out.some((p) => p.text === text)) out.push({ head, text });
    }
    return;
  }
  if (Array.isArray(node)) node.forEach((v, i) => collect(v, `${path}.${i}`, out, depth + 1));
  else if (typeof node === "object") for (const [k, v] of Object.entries(node)) collect(v, `${path}.${k}`, out, depth + 1);
}

export function parseOcds(raw: string): FullNotice | null {
  const data = JSON.parse(raw) as { releases?: { tender?: Record<string, unknown> }[] };
  const t = data.releases?.[0]?.tender;
  if (!t) return null;
  const passages: Passage[] = [];
  collect(t, "tender", passages);
  const enquiry = (t.enquiryPeriod as { endDate?: string } | undefined)?.endDate;
  const terms = t.submissionTerms as { languages?: string[] } | undefined;
  return {
    passages,
    questionsBy: enquiry?.slice(0, 10),
    languages: (terms?.languages ?? []).map((l) => (l === "en" ? "English" : l === "cy" ? "Welsh" : l)),
    submitUrl: typeof t.submissionMethodDetails === "string" ? /https?:\/\/\S+/.exec(t.submissionMethodDetails)?.[0] : undefined,
    official: true
  };
}

async function load(url: string): Promise<string> {
  const res = await fetch(url, { headers: { accept: "application/json, application/xml, text/xml" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`source ${res.status}`);
  return res.text();
}

export async function fullNotice(n: Notice): Promise<FullNotice> {
  const fallback: FullNotice = {
    passages: [{ head: n.title, text: n.summary }],
    languages: n.lang === "eng" ? ["English"] : [],
    docsUrl: n.docs,
    official: false
  };
  const id = n.url.split("/").pop() ?? "";
  try {
    if (n.source === "ted") {
      const full = parseEforms(await load(`https://ted.europa.eu/en/notice/${id}/xml`));
      if (full.passages.length) return { ...full, docsUrl: full.docsUrl ?? n.docs };
    } else if (n.source === "wb") {
      const data = JSON.parse(await load(`https://search.worldbank.org/api/v2/procnotices?format=json&rows=1&id=${id}`)) as { procnotices?: { notice_text?: string }[] };
      const text = plain(data.procnotices?.[0]?.notice_text);
      if (text.length > 200)
        return { ...fallback, passages: (text.match(/[\s\S]{1,850}(?:\. |$)/g) ?? [text]).slice(0, 11).map((t) => ({ head: "Notice text", text: clip(t, 900) })), official: true };
    } else if (n.source === "fts" || n.source === "cf") {
      const url =
        n.source === "fts"
          ? `https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/${id}`
          : `https://www.contractsfinder.service.gov.uk/Published/Notice/OCDS/${id}`;
      const full = parseOcds(await load(url));
      if (full?.passages.length) return { ...full, docsUrl: n.docs, languages: full.languages.length ? full.languages : ["English"] };
    }
  } catch {}
  return fallback;
}

export function sourceText(f: FullNotice, max = 9000): string {
  let out = "";
  for (const p of f.passages) {
    const line = `[${p.head}] ${p.text}\n`;
    if (out.length + line.length > max) break;
    out += line;
  }
  return out;
}
