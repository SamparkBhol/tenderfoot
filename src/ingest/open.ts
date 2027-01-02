import { countryByName } from "../lib/geo";
import { clip, dayOf, isoOf, num } from "../lib/util";
import type { Notice, SourceId } from "../model";
import { type Rates, toEur } from "./fx";
import { ocdsNotice, type Release } from "./ocds";

export interface OpenStep {
  notices: Notice[];
  seen: number;
  next?: string;
}

export interface OpenFeed {
  hours: number;
  gap?: number;
  step: (cursor: string | undefined, day: number, rates: Rates) => Promise<OpenStep>;
}

const AGENT = "Tenderfoot/1.0 (open tender reader)";

export class Later extends Error {
  constructor(message: string, readonly wait: number) {
    super(message);
  }
}

function askedWait(header: string | null): number {
  if (!header) return 0;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Math.max(0, Math.min(2 * 86400000, ms || 0));
}

export async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: { "user-agent": AGENT, accept: "*/*" }, signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Later(`feed ${res.status} ${new URL(url).hostname}`, askedWait(res.headers.get("retry-after")));
  return res;
}

export const plain = (html: unknown): string =>
  String(html ?? "")
    .replace(/<(br|\/p|\/li|\/tr|\/h\d)[^>]*>/gi, ". ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&[lr]squo;|&#39;|&apos;/g, "'")
    .replace(/&[lr]dquo;|&quot;/g, '"')
    .replace(/&[nm]dash;/g, "-")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&[a-z]+;/gi, " ")
    .replace(/(\s*\.\s*){2,}/g, ". ")
    .replace(/\s+/g, " ")
    .trim();

function money(amount: number, currency: string, rates: Rates): Pick<Notice, "value" | "amount" | "currency"> {
  if (!(amount > 100)) return {};
  const value = toEur(amount, currency, rates);
  return value > 100 ? { value: Math.round(value), amount, currency } : {};
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function bankDate(s: string | undefined): string {
  const m = /^(\d{1,2})-([A-Z][a-z]{2})-(\d{4})$/.exec(s ?? "");
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0;
  return m && month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}

interface BankNotice {
  id: string;
  notice_type?: string;
  noticedate?: string;
  notice_lang_name?: string;
  submission_deadline_date?: string;
  project_ctry_name?: string;
  project_name?: string;
  bid_description?: string;
  procurement_method_name?: string;
  contact_organization?: string;
  notice_text?: string;
}

const BANK_LANG: Record<string, string> = { English: "eng", French: "fra", Spanish: "spa", Portuguese: "por", Russian: "rus", Arabic: "ara" };

const worldBank: OpenFeed = {
  hours: 8,
  async step(cursor, day, rates) {
    void rates;
    const os = Number(cursor ?? 0);
    const res = await get(`https://search.worldbank.org/api/v2/procnotices?format=json&rows=100&os=${os}&srt=submission_deadline_date&order=desc`);
    const rows = ((await res.json()) as { procnotices?: BankNotice[] }).procnotices ?? [];
    const open = rows.filter((r) => dayOf(r.submission_deadline_date) >= day);
    const notices = open.flatMap((r): Notice[] => {
      if (!r.bid_description || /individual/i.test(r.procurement_method_name ?? "") || /award|general/i.test(r.notice_type ?? "")) return [];
      const text = plain(r.notice_text);
      const access = /international(ly)?\s+(open\s+)?(competitive|bidding|market)|open international/i.test(text)
        ? "Open to bidders from any country"
        : /national(ly)?\s+(open\s+)?(competitive|bidding|market)|open national/i.test(text)
          ? "Run as a national competition"
          : undefined;
      return [
        {
          key: `wb:${r.id}`,
          source: "wb",
          kind: "tender",
          title: clip(plain(r.bid_description), 300),
          label: r.notice_type,
          lang: BANK_LANG[r.notice_lang_name ?? "English"] ?? "eng",
          summary: clip([r.project_name ? `Project: ${r.project_name}.` : "", text].join(" "), 1500),
          buyer: clip(r.contact_organization ?? "World Bank borrower", 160),
          country: countryByName(r.project_ctry_name),
          cpv: [],
          published: bankDate(r.noticedate) || isoOf(day),
          deadline: r.submission_deadline_date?.slice(0, 10),
          procedure: r.procurement_method_name,
          access,
          url: `https://projects.worldbank.org/en/projects-operations/procurement-detail/${r.id}`
        }
      ];
    });
    return { notices, seen: rows.length, next: open.length === rows.length && rows.length === 100 ? String(os + 100) : undefined };
  }
};

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < text.length) {
    if (text[i] === '"') {
      let out = "";
      let j = i + 1;
      for (;;) {
        const k = text.indexOf('"', j);
        if (k < 0) return [];
        out += text.slice(j, k);
        if (text[k + 1] !== '"') {
          i = k + 1;
          break;
        }
        out += '"';
        j = k + 2;
      }
      row.push(out);
    } else {
      let k = i;
      while (k < text.length && text[k] !== "," && text[k] !== "\n" && text[k] !== "\r") k++;
      row.push(text.slice(i, k));
      i = k;
    }
    if (text[i] === ",") {
      i++;
      if (i >= text.length || text[i] === "\n" || text[i] === "\r") row.push("");
      if (text[i] !== "\n" && text[i] !== "\r") continue;
    }
    while (text[i] === "\r" || text[i] === "\n") i++;
    rows.push(row);
    row = [];
  }
  const head = rows.shift() ?? [];
  return rows.map((r) => Object.fromEntries(head.map((h, n) => [h, r[n] ?? ""])));
}

const CA_SLICE = 160;

const canada: OpenFeed = {
  hours: 12,
  async step(cursor, day) {
    const rows = parseCsv(await (await get("https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv")).text());
    const at = Number(cursor ?? 0);
    const part = rows.slice(at, at + CA_SLICE);
    const notices = part.flatMap((r): Notice[] => {
      const title = plain(r["title-titre-eng"]);
      const deadline = r["tenderClosingDate-appelOffresDateCloture"]?.slice(0, 10);
      const given = r["noticeURL-URLavis-eng"] ?? "";
      const number = r["solicitationNumber-numeroSollicitation"] || r["referenceNumber-numeroReference"];
      const url = /^https?:/.test(given) ? given : `https://canadabuys.canada.ca/en/tender-opportunities?words=${encodeURIComponent(number)}`;
      if (!title || !deadline || dayOf(deadline) < day) return [];
      const trade = r["tradeAgreements-accordsCommerciaux-eng"] ?? "";
      return [
        {
          key: `ca:${r["referenceNumber-numeroReference"]}`,
          source: "ca",
          kind: "tender",
          title: clip(title, 300),
          label: clip(plain((r["unspscDescription-eng"] || r["gsinDescription-nibsDescription-eng"] || "").replace(/\*/g, " ")), 120) || undefined,
          lang: "eng",
          summary: clip(plain(r["tenderDescription-descriptionAppelOffres-eng"]), 1500),
          buyer: clip(r["contractingEntityName-nomEntitContractante-eng"] ?? "", 160),
          country: "CA",
          city: clip(r["contractingEntityAddressCity-entiteContractanteAdresseVille-eng"] ?? "", 60) || undefined,
          cpv: [],
          published: (r["amendmentDate-dateModification"] || r["publicationDate-datePublication"] || isoOf(day)).slice(0, 10),
          deadline,
          procedure: clip(r["procurementMethod-methodeApprovisionnement-eng"] ?? "", 80) || undefined,
          access: /European Union|Trans-Pacific|World Trade|WTO/i.test(trade) ? "Open to firms from Canada's trade partners" : undefined,
          url
        }
      ];
    });
    return { notices, seen: part.length, next: at + CA_SLICE < rows.length ? String(at + CA_SLICE) : undefined };
  }
};

interface ZaRelease {
  ocid?: string;
  date?: string;
  tender?: {
    title?: string;
    description?: string;
    value?: { amount?: number; currency?: string };
    tenderPeriod?: { endDate?: string };
    procuringEntity?: { name?: string };
    documents?: { url?: string }[];
    mainProcurementCategory?: string;
  };
  buyer?: { name?: string };
}

const southAfrica: OpenFeed = {
  hours: 8,
  async step(cursor, day, rates) {
    const page = Number(cursor ?? 1);
    const pages = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        get(`https://ocds-api.etenders.gov.za/api/OCDSReleases?PageNumber=${page + i}&PageSize=10&dateFrom=${isoOf(day - 21)}&dateTo=${isoOf(day)}`)
          .then(async (r) => ((await r.json()) as { releases?: ZaRelease[] }).releases ?? [])
          .catch(() => null)
      )
    );
    if (pages.every((p) => p === null)) {
      if (page > 200) return { notices: [], seen: 0 };
      if (page === 1) throw new Error("feed 500 ocds-api.etenders.gov.za");
    }
    const rows = pages.flatMap((p) => p ?? []);
    const ended = pages.some((p) => p !== null && p.length < 10);
    const notices = rows.flatMap((r): Notice[] => {
      const t = r.tender;
      const deadline = t?.tenderPeriod?.endDate?.slice(0, 10);
      const title = plain(t?.description || t?.title);
      if (!t || !r.ocid || !deadline || dayOf(deadline) < day || title.length < 6) return [];
      const lower = title === title.toUpperCase() ? title.charAt(0) + title.slice(1).toLowerCase() : title;
      return [
        {
          key: `za:${r.ocid}`,
          source: "za",
          kind: "tender",
          title: clip(lower, 300),
          lang: "eng",
          summary: clip([lower, t.title ? `Reference ${t.title}.` : ""].join(". "), 1500),
          buyer: clip(t.procuringEntity?.name ?? r.buyer?.name ?? "", 160),
          country: "ZA",
          cpv: [],
          published: (r.date ?? isoOf(day)).slice(0, 10),
          deadline,
          ...money(num(t.value?.amount), t.value?.currency ?? "ZAR", rates),
          nature: t.mainProcurementCategory || undefined,
          docs: t.documents?.[0]?.url,
          url: "https://www.etenders.gov.za/Home/opportunities?id=1"
        }
      ];
    });
    return { notices, seen: rows.length, next: !ended && page < 200 ? String(page + 4) : undefined };
  }
};

const colombia: OpenFeed = {
  hours: 12,
  async step(cursor, day, rates) {
    const offset = Number(cursor ?? 0);
    const where = `estado_de_apertura_del_proceso='Abierto' AND fecha_de_recepcion_de>'${isoOf(day + 2)}'`;
    const res = await get(`https://www.datos.gov.co/resource/p6dx-8zbt.json?$limit=200&$offset=${offset}&$order=id_del_proceso&$where=${encodeURIComponent(where)}`);
    const rows = (await res.json()) as Record<string, unknown>[];
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const notices = rows.flatMap((r): Notice[] => {
      const title = plain(str(r.nombre_del_procedimiento));
      const url = (r.urlproceso as { url?: string } | undefined)?.url;
      if (title.length < 6 || !url) return [];
      const text = title === title.toUpperCase() ? title.charAt(0) + title.slice(1).toLowerCase() : title;
      return [
        {
          key: `co:${str(r.id_del_proceso)}`,
          source: "co",
          kind: "tender",
          title: clip(text, 300),
          lang: "spa",
          summary: clip(plain(str(r.descripci_n_del_procedimiento)), 1500),
          buyer: clip(str(r.entidad), 160),
          country: "CO",
          city: clip(str(r.ciudad_entidad), 60) || undefined,
          cpv: [],
          published: str(r.fecha_de_ultima_publicaci).slice(0, 10) || isoOf(day),
          deadline: str(r.fecha_de_recepcion_de).slice(0, 10) || undefined,
          ...money(num(r.precio_base), "COP", rates),
          procedure: clip(str(r.modalidad_de_contratacion), 80) || undefined,
          nature: str(r.tipo_de_contrato) || undefined,
          url
        }
      ];
    });
    return { notices, seen: rows.length, next: rows.length === 200 ? String(offset + 200) : undefined };
  }
};

function longest(node: unknown, depth = 0): string {
  if (depth > 9 || node == null) return "";
  if (typeof node === "string") return /^https?:|^[\d\s.:-]+$/.test(node) ? "" : node;
  let best = "";
  for (const [k, v] of Object.entries(node as object)) {
    const t = typeof v === "string" && !/desc|objet|resume|titre|presentation|caracteristique/i.test(k) ? "" : longest(v, depth + 1);
    if (t.length > best.length) best = t;
  }
  return best;
}

const france: OpenFeed = {
  hours: 12,
  async step(cursor, day) {
    const offset = Number(cursor ?? 0);
    const where = `datelimitereponse>=date'${isoOf(day)}' and famille!="JOUE" and nature="APPEL_OFFRE" and datelimitereponse<date'${isoOf(day + 500)}'`;
    const fields = "idweb,objet,donnees,nomacheteur,dateparution,datelimitereponse,descripteur_libelle,type_marche_facette,procedure_libelle,url_avis";
    const res = await get(
      `https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records?limit=100&offset=${offset}&order_by=idweb&select=${fields}&where=${encodeURIComponent(where)}`
    );
    const rows = ((await res.json()) as { results?: Record<string, unknown>[] }).results ?? [];
    const notices = rows.flatMap((r): Notice[] => {
      const title = plain(r.objet);
      if (title.length < 6 || !r.idweb) return [];
      let detail = "";
      try {
        detail = longest(typeof r.donnees === "string" ? JSON.parse(r.donnees) : r.donnees);
      } catch {}
      const labels = Array.isArray(r.descripteur_libelle) ? (r.descripteur_libelle as string[]).join(", ") : "";
      return [
        {
          key: `fr:${String(r.idweb)}`,
          source: "fr",
          kind: "tender",
          title: clip(title, 300),
          label: clip(labels, 120) || undefined,
          lang: "fra",
          summary: clip(plain(detail.length > title.length ? detail : title), 1500),
          buyer: clip(String(r.nomacheteur ?? ""), 160),
          country: "FR",
          cpv: [],
          published: String(r.dateparution ?? isoOf(day)).slice(0, 10),
          deadline: String(r.datelimitereponse ?? "").slice(0, 10) || undefined,
          procedure: clip(String(r.procedure_libelle ?? ""), 80) || undefined,
          nature: Array.isArray(r.type_marche_facette) ? (r.type_marche_facette as string[]).join(", ").toLowerCase() : undefined,
          url: String(r.url_avis ?? `https://www.boamp.fr/pages/avis/?q=idweb:${String(r.idweb)}`)
        }
      ];
    });
    return { notices, seen: rows.length, next: rows.length === 100 && offset < 9800 ? String(offset + 100) : undefined };
  }
};

const scotland: OpenFeed = {
  hours: 8,
  async step(cursor, day, rates) {
    const back = Number(cursor ?? 0);
    const d = new Date(isoOf(day) + "T00:00:00Z");
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - back);
    const month = `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;
    const res = await get(`https://api.publiccontractsscotland.gov.uk/v1/Notices?dateFrom=${month}&noticeType=2&outputType=0`);
    const rows = ((await res.json()) as { releases?: Release[] }).releases ?? [];
    const notices = rows.map((r) => ocdsNotice("sco", r, rates, day)).filter((n): n is Notice => n !== null);
    return { notices, seen: rows.length, next: back < 2 ? String(back + 1) : undefined };
  }
};

export const OPEN_FEEDS: Partial<Record<SourceId, OpenFeed>> = { wb: worldBank, ca: canada, za: southAfrica, co: colombia, fr: france, sco: scotland };
