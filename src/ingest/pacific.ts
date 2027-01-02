import { countryByName } from "../lib/geo";
import { clip, dayOf, isoOf } from "../lib/util";
import type { Notice, SourceId } from "../model";
import { toEur } from "./fx";
import { get, plain, type OpenFeed } from "./open";

const MONTH: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12"
};

export function wordDate(text: string | undefined): string {
  const t = text ?? "";
  const a = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/.exec(t);
  if (a && MONTH[a[2].toLowerCase()]) return `${a[3]}-${MONTH[a[2].toLowerCase()]}-${a[1].padStart(2, "0")}`;
  const b = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(t);
  return b && MONTH[b[1].toLowerCase()] ? `${b[3]}-${MONTH[b[1].toLowerCase()]}-${b[2].padStart(2, "0")}` : "";
}

function stateFeed(source: SourceId, host: string, place: string): OpenFeed {
  return {
    hours: 8,
    async step(cursor, day) {
      const page = Number(cursor ?? 1);
      const html = await (await get(`https://${host}/tender/search?preset=open&page=${page}`)).text();
      const rows = [...html.matchAll(/<tr id="tenderRow(\d+)"[^>]*>([\s\S]*?)<\/tr>/g)];
      const total = Number(/of\s+(\d+)\s*</.exec(html)?.[1] ?? rows.length);
      const notices = rows.flatMap(([, id, body]): Notice[] => {
        const title = plain(/tenderRowTitle"[^>]*>([\s\S]*?)<\/a>/.exec(body)?.[1]);
        const details = [...body.matchAll(/class="line-item-detail"[^>]*>([\s\S]*?)<\/span>/g)].map((m) => plain(m[1]));
        const buyer = details.find((d) => d.startsWith("Issued by:"))?.slice(10).trim() ?? place;
        const label = details.find((d) => d.startsWith("UNSPSC"))?.replace(/^UNSPSC[^:]*:\s*\d*\s*-?\s*/, "");
        const deadline = wordDate(/class="closing_date"[^>]*>([\s\S]*?)<\/span>/.exec(body)?.[1]);
        if (!title || !deadline || dayOf(deadline) < day) return [];
        return [
          {
            key: `${source}:${id}`,
            source,
            kind: "tender",
            title: clip(title, 300),
            label: label ? clip(label, 120) : undefined,
            lang: "eng",
            summary: clip([title, label ? `Category ${label}` : "", ...details.filter((d) => !d.startsWith("Issued") && !d.startsWith("UNSPSC"))].filter(Boolean).join(". "), 1500),
            buyer: clip(buyer, 160),
            country: "AU",
            city: place,
            cpv: [],
            published: wordDate(/class="opening_date"[^>]*>([\s\S]*?)<\/span>/.exec(body)?.[1]) || isoOf(day),
            deadline,
            url: `https://${host}/tender/view?id=${id}`
          }
        ];
      });
      return { notices, seen: rows.length, next: rows.length && page * 25 < total && page < 20 ? String(page + 1) : undefined };
    }
  };
}

const ausTender: OpenFeed = {
  hours: 6,
  async step(_cursor, day) {
    const xml = await (await get("https://www.tenders.gov.au/public_data/rss/rss.xml")).text();
    const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
    if (!items.length) throw new Error("austender has no items");
    const field = (x: string, tag: string) => plain((new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(x)?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, ""));
    const notices = items.flatMap((x): Notice[] => {
      const title = field(x, "title");
      const link = field(x, "link");
      const text = field(x, "description");
      const published = wordDate(field(x, "pubDate")) || isoOf(day);
      const deadline = wordDate(/clos\w*\D{0,30}?(\d{1,2}[\s-]+[A-Za-z]{3}[a-z]*[\s-]+\d{4})/i.exec(text)?.[1]?.replace(/-/g, " "));
      if (!title || !/^https?:/.test(link) || (deadline && dayOf(deadline) < day)) return [];
      return [
        {
          key: `au:${link.split("/").pop()}`,
          source: "au",
          kind: "tender",
          title: clip(title, 300),
          lang: "eng",
          summary: clip(text || title, 1500),
          buyer: clip(/Agency:?\s*([^.;]{3,120})/i.exec(text)?.[1] ?? "Australian Government", 160),
          country: "AU",
          cpv: [],
          published,
          deadline: deadline || undefined,
          until: deadline ? undefined : isoOf(dayOf(published) + 30),
          url: link
        }
      ];
    });
    return { notices, seen: items.length };
  }
};

const singapore: OpenFeed = {
  hours: 4,
  async step(_cursor, day) {
    const html = (await (await get("https://www.gebiz.gov.sg/ptn/opportunity/BOListing.xhtml?origin=menu")).text()).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
    const parts = html.split(/directlink\.xhtml\?docCode=/).slice(1);
    const notices = parts.flatMap((p): Notice[] => {
      const code = /^[A-Za-z0-9/_-]+/.exec(p)?.[0];
      const text = plain(p.slice(p.indexOf(">") + 1)).replace(/\bLOADING\b/g, " ").replace(/\s+/g, " ");
      const m = /^(.*?)\s+Agency\s+(.*?)\s+Published\s+(.*?)\s+Procurement Category\s+(.*?)\s+Closing on\s+(\d{1,2} [A-Za-z]{3} \d{4})/.exec(text);
      const deadline = wordDate(m?.[5]);
      if (!code || !m || !deadline || dayOf(deadline) < day) return [];
      return [
        {
          key: `sg:${code}`,
          source: "sg",
          kind: "tender",
          title: clip(m[1], 300),
          label: clip(m[4].replace(/⇒/g, ","), 120),
          lang: "eng",
          summary: clip(`${m[1]}. Category ${m[4].replace(/⇒/g, ",")}.`, 1500),
          buyer: clip(m[2], 160),
          country: "SG",
          cpv: [],
          published: wordDate(m[3]) || isoOf(day),
          deadline,
          url: `https://www.gebiz.gov.sg/ptn/opportunity/directlink.xhtml?docCode=${code}`
        }
      ];
    });
    if (!parts.length) throw new Error("gebiz layout changed");
    return { notices, seen: parts.length };
  }
};

interface TwRecord {
  brief?: { type?: string; title?: string; category?: string };
  job_number?: string;
  unit_id?: string;
  unit_name?: string;
  budget_amount?: number | null;
  source_url?: string;
  url?: string;
}

const TW_DAYS = 14;
const TW_OPEN = new Set(["公開招標公告", "公開招標更正公告", "經公開評選或公開徵求之限制性招標公告", "選擇性招標(建立合格廠商名單)公告"]);

const taiwan: OpenFeed = {
  hours: 16,
  gap: 20 * 60000,
  async step(cursor, day, rates) {
    const back = Number(cursor ?? 0);
    const date = isoOf(day - back);
    const res = await get(`https://pcc-api.openfun.app/api/listbydate?date=${date.replaceAll("-", "")}`);
    const rows = ((await res.json()) as { records?: TwRecord[] }).records ?? [];
    const notices = rows.flatMap((r): Notice[] => {
      const title = plain(r.brief?.title);
      if (!TW_OPEN.has(r.brief?.type ?? "") || title.length < 4 || !r.unit_id || !r.job_number) return [];
      const amount = r.budget_amount ?? 0;
      const value = toEur(amount, "TWD", rates);
      const label = (r.brief?.category ?? "").replace(/^[^\d]*\d+-?/, "");
      return [
        {
          key: `tw:${r.unit_id}:${r.job_number}`,
          source: "tw",
          kind: "tender",
          title: clip(title, 300),
          label: label ? clip(label, 120) : undefined,
          lang: "zho",
          summary: clip([title, r.brief?.category ?? "", r.unit_name ?? ""].join("。"), 1500),
          buyer: clip(r.unit_name ?? "", 160),
          country: "TW",
          cpv: [],
          published: date,
          until: isoOf(day - back + TW_DAYS),
          ...(value > 100 ? { value: Math.round(value), amount, currency: "TWD" } : {}),
          url: r.source_url ?? `https://pcc-api.openfun.app${r.url ?? ""}`
        }
      ];
    });
    return { notices, seen: rows.length, next: back < TW_DAYS - 1 ? String(back + 1) : undefined };
  }
};

const AIIB = "https://www.aiib.org";
const AIIB_OPEN = /expression|invitation for|request for (bid|proposal)|prequalification|specific procurement/i;

const asiaBank: OpenFeed = {
  hours: 12,
  async step(_cursor, day) {
    const js = await (await get(`${AIIB}/en/opportunities/business/project-procurement/_common/ppo-data-all.js`)).text();
    const rows = [...js.matchAll(/\{id:"([^"]*)",cd:"([^"]*)",mb:"([^"]*)",pj:"([^"]*)",ds:"([^"]*)"[^}]*?st:"([^"]*)",ct:"([^"]*)",tp:"([^"]*)",dc:"([^"]*)"/g)];
    if (!rows.length) throw new Error("aiib layout changed");
    const notices = rows.flatMap(([, id, cd, member, project, text, sector, , type, doc]): Notice[] => {
      const published = wordDate(id);
      const deadline = wordDate(cd);
      if (!published || !AIIB_OPEN.test(type) || (deadline ? dayOf(deadline) < day : dayOf(published) < day - 30)) return [];
      const place = countryByName(member) !== "ZZ" ? countryByName(member) : countryByName(project);
      const title = plain(text || project);
      return [
        {
          key: `aiib:${doc || id + project}`,
          source: "aiib",
          kind: "tender",
          title: clip(title, 300),
          label: type,
          lang: "eng",
          summary: clip([plain(project), plain(text), sector ? `Sector ${sector}` : "", type].filter(Boolean).join(". "), 1500),
          buyer: "Project funded by the Asian Infrastructure Investment Bank",
          country: place,
          cpv: [],
          published,
          deadline: deadline || undefined,
          until: deadline ? undefined : isoOf(dayOf(published) + 30),
          access: "Open to bidders from any country",
          docs: doc ? AIIB + encodeURI(decodeURI(doc)) : undefined,
          url: doc ? AIIB + encodeURI(decodeURI(doc)) : `${AIIB}/en/opportunities/business/project-procurement/list.html`
        }
      ];
    });
    return { notices, seen: rows.length };
  }
};

export const PACIFIC_FEEDS: Partial<Record<SourceId, OpenFeed>> = {
  au: ausTender,
  vic: stateFeed("vic", "www.tenders.vic.gov.au", "Victoria"),
  act: stateFeed("act", "www.tenders.act.gov.au", "Canberra"),
  sg: singapore,
  tw: taiwan,
  aiib: asiaBank
};
