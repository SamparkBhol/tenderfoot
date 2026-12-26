import type { AwardIndex } from "../index/awards";
import { FLAG_SME, type Hit, type LiveIndex } from "../index/live";
import { toCode } from "../index/quant";

export interface Weights {
  sem: number;
  group: number;
  division: number;
  sme: number;
  ease: number;
  value: number;
}

export const DEFAULT_WEIGHTS: Weights = { sem: 1, group: 0.3, division: 0.12, sme: 0.06, ease: 0.05, value: 0.06 };

export interface Reason {
  code: "match" | "won" | "bids" | "sme" | "flag" | "value";
  n?: number;
}

export interface Ranked extends Hit {
  sem: number;
  reasons: Reason[];
}

export interface Neighbourhood {
  total: number;
  groups: Map<number, number>;
  divisions: Map<number, number>;
  value: number;
}

const NEAR_K = 400;
const NEAR_DIST = 112;

export function neighbourhood(awards: AwardIndex, query: Float32Array): Neighbourhood {
  const near = awards.n ? awards.nearest(toCode(query), NEAR_K, NEAR_DIST) : [];
  const groups = new Map<number, number>();
  const divisions = new Map<number, number>();
  const values: number[] = [];
  for (const { pos } of near) {
    const cpv = awards.cpv[pos];
    if (cpv) {
      const g = Math.floor(cpv / 100000);
      const d = Math.floor(cpv / 1000000);
      groups.set(g, (groups.get(g) ?? 0) + 1);
      divisions.set(d, (divisions.get(d) ?? 0) + 1);
    }
    if (awards.value[pos] > 0) values.push(awards.value[pos]);
  }
  values.sort((a, b) => a - b);
  return { total: near.length, groups, divisions, value: values.length ? values[values.length >> 1] : 0 };
}

export function features(live: LiveIndex, hood: Neighbourhood, hit: Hit): number[] {
  const p = hit.pos;
  const cpv = live.cpv[p];
  const total = hood.total || 1;
  const group = cpv ? (hood.groups.get(Math.floor(cpv / 100000)) ?? 0) / total : 0;
  const division = cpv ? (hood.divisions.get(Math.floor(cpv / 1000000)) ?? 0) / total : 0;
  const sme = live.smeRate[p] === 255 ? 0.5 : live.smeRate[p] / 100;
  const ease = live.bids[p] ? 1 / (1 + live.bids[p] / 3) : 0.4;
  const v = live.value[p];
  const value = v > 0 && hood.value > 0 ? Math.exp(-Math.abs(Math.log(v / hood.value)) / 2) : 0.4;
  return [Math.max(0, Math.min(1, (hit.score - 0.35) / 0.45)), group, division, sme, ease, value];
}

export function rank(live: LiveIndex, awards: AwardIndex, query: Float32Array, hits: Hit[], w: Weights): Ranked[] {
  const hood = neighbourhood(awards, query);
  const out = hits.map((hit): Ranked => {
    const f = features(live, hood, hit);
    const p = hit.pos;
    const score = w.sem * f[0] + w.group * f[1] + w.division * f[2] + w.sme * f[3] + w.ease * f[4] + w.value * f[5];
    const reasons: Reason[] = [];
    if (f[0] >= 0.55) reasons.push({ code: "match", n: Math.round(f[0] * 100) });
    const won = live.cpv[p] ? hood.groups.get(Math.floor(live.cpv[p] / 100000)) ?? 0 : 0;
    if (won >= 3) reasons.push({ code: "won", n: won });
    if (live.bids[p]) reasons.push({ code: "bids", n: live.bids[p] });
    if (live.smeRate[p] !== 255 && live.nSim[p] >= 10) reasons.push({ code: "sme", n: live.smeRate[p] });
    if (live.flags[p] & FLAG_SME) reasons.push({ code: "flag" });
    return { pos: p, score, sem: hit.score, reasons };
  });
  return out.sort((a, b) => b.score - a.score);
}
