import type { AwardIndex } from "../index/awards";
import { toCode } from "../index/quant";
import { fetchByNumbers } from "../ingest/ted";
import { countryCode } from "../lib/geo";
import { median } from "../lib/util";

export interface Market {
  country: string;
  awards: number;
  value?: number;
  bids?: number;
  smallShare?: number;
  open: number;
}

export interface Named {
  name: string;
  country: string;
  count: number;
  url: string;
}

export interface Direction {
  basis: number;
  value?: number;
  bids?: number;
  markets: Market[];
  buyers: Named[];
  winners: Named[];
}

const PER_NOTICE = 400;
const MAX_DIST = 76;
const STRICT = 62;
const link = (pub: string) => `https://ted.europa.eu/en/notice/-/detail/${pub}`;

const tally = <T>(m: Map<number, T[]>, key: number, v: T) => {
  const list = m.get(key);
  if (list) list.push(v);
  else m.set(key, [v]);
};

const family = (cpv: number): number => {
  const division = Math.floor(cpv / 1000000);
  return division === 48 || division === 72 ? 72 : Math.floor(cpv / 100000);
};

export interface Anchor {
  vec: Int8Array;
  cpv: string[];
}

export function similarAwards(awards: AwardIndex, anchors: Anchor[]): number[] {
  const hits = new Map<number, number>();
  for (const a of anchors) {
    const exact = new Set(a.cpv.map((c) => Number(c.slice(0, 3))).filter((g) => g > 0));
    const related = new Set(a.cpv.map((c) => family(Number(c))).filter((g) => g > 0));
    for (const h of awards.nearest(toCode(a.vec), PER_NOTICE, MAX_DIST)) {
      const same = exact.has(Math.floor(awards.cpv[h.pos] / 100000));
      if (!same && (h.dist > STRICT || (related.size > 0 && !related.has(family(awards.cpv[h.pos]))))) continue;
      hits.set(h.pos, Math.min(h.dist, hits.get(h.pos) ?? 999));
    }
  }
  return [...hits].sort((x, y) => x[1] - y[1]).map(([p]) => p);
}

export async function direction(awards: AwardIndex, anchors: Anchor[], open: Map<string, number>): Promise<Direction> {
  const near = similarAwards(awards, anchors);
  const byCountry = new Map<number, number[]>();
  const byBuyer = new Map<number, number[]>();
  const byWinner = new Map<number, number[]>();
  for (const p of near) {
    tally(byCountry, awards.country[p], p);
    if (awards.source[p] === 0) {
      tally(byBuyer, awards.buyer[p], p);
      if (!awards.winners[p * 3 + 1] && awards.winners[p * 3]) tally(byWinner, awards.winners[p * 3], p);
    }
  }
  const values = (list: number[]) => list.map((p) => awards.value[p]).filter((v) => v > 1000);
  const bids = (list: number[]) => list.map((p) => awards.bids[p]).filter((b) => b > 0);
  const markets = [...byCountry]
    .filter(([c, l]) => c > 0 && l.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 8)
    .map(([c, l]): Market => {
      const sized = l.filter((p) => awards.size[p] > 0);
      const v = values(l);
      const b = bids(l);
      const code = countryCode(c);
      return {
        country: code,
        awards: l.length,
        value: v.length >= 3 ? Math.round(median(v)) : undefined,
        bids: b.length >= 3 ? Math.round(median(b)) : undefined,
        smallShare: sized.length >= 5 ? Math.round((100 * sized.filter((p) => awards.size[p] < 4).length) / sized.length) : undefined,
        open: open.get(code) ?? 0
      };
    });
  const top = (m: Map<number, number[]>) => [...m].filter(([, l]) => l.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 8);
  const pub = (p: number) => `${awards.pub[p]}-${awards.year[p]}`;
  const buyers = top(byBuyer);
  const winners = top(byWinner);
  const info = await fetchByNumbers([...new Set([...buyers, ...winners].map(([, l]) => pub(l[0])))]).catch(() => new Map());
  const named = (rows: [number, number[]][], pick: (i: { buyer: string; winners: string[] }) => string | undefined): Named[] =>
    rows.flatMap(([, l]) => {
      const i = info.get(pub(l[0]));
      const name = i ? pick(i) : undefined;
      return name ? [{ name, country: countryCode(awards.country[l[0]]), count: l.length, url: link(pub(l[0])) }] : [];
    });
  const v = values(near);
  const b = bids(near);
  return {
    basis: near.length,
    value: v.length ? Math.round(median(v)) : undefined,
    bids: b.length ? Math.round(median(b)) : undefined,
    markets,
    buyers: named(buyers, (i) => i.buyer),
    winners: named(winners, (i) => i.winners[0])
  };
}
