import { docText, embed } from "../ai/embed";
import type { Budget } from "../budget";
import type { AwardIndex } from "../index/awards";
import { FLAG_SME, type LiveIndex } from "../index/live";
import { toCode, toInt8 } from "../index/quant";
import { countryIndex } from "../lib/geo";
import { clip, dayOf, hash53, today } from "../lib/util";
import { KINDS, SOURCES, type Notice } from "../model";
import { SEG_AWARD, SEG_LIVE, type Store } from "../store";
import type { Rates } from "./fx";
import { TED_PAGE, TED_WINDOW, fetchAwards, fetchLive, toAward, toNotice, type TedPage } from "./ted";

export const NEAR_K = 60;
export const NEAR_DIST = 96;

export interface WindowJob {
  stack: [number, number][];
  page: number;
  through: number;
  seen: number;
  added: number;
  fails: number;
  error?: string;
  ok?: number;
}

export interface Deps {
  ai: Ai;
  live: LiveIndex;
  awards: AwardIndex;
  store: Store;
  budget: Budget;
  rates: Rates;
}

export function newJob(from: number, to: number): WindowJob {
  return { stack: [[from, to]], page: 1, through: to, seen: 0, added: 0, fails: 0 };
}

export function seed(job: WindowJob, overlap: number, lag: number) {
  const end = today() - lag;
  if (job.stack.length || end <= job.through) return;
  job.stack.push([job.through + 1 - overlap, end]);
  job.through = end;
  job.page = 1;
}

async function advance(
  job: WindowJob,
  load: (from: number, to: number, page: number) => Promise<TedPage>,
  handle: (rows: Record<string, unknown>[]) => Promise<number>
): Promise<boolean> {
  const top = job.stack[job.stack.length - 1];
  if (!top) return false;
  const [from, to] = top;
  const page = await load(from, to, job.page);
  if (job.page === 1 && page.total > TED_WINDOW && to > from) {
    const mid = (from + to) >> 1;
    job.stack.pop();
    job.stack.push([from, mid], [mid + 1, to]);
    return true;
  }
  job.added += await handle(page.notices);
  job.seen += page.notices.length;
  const reach = Math.min(page.total, TED_WINDOW);
  if (!page.notices.length || job.page * TED_PAGE >= reach) {
    job.stack.pop();
    job.page = 1;
  } else job.page++;
  job.ok = Date.now();
  return true;
}

export function flushLive(d: Deps) {
  for (const seg of d.live.dirty) {
    const data = d.live.pack(seg);
    d.store.putSegment(SEG_LIVE, seg, data.length, data);
  }
  d.live.dirty.clear();
}

export function flushAwards(d: Deps) {
  for (const seg of d.awards.dirty) {
    const data = d.awards.pack(seg);
    d.store.putSegment(SEG_AWARD, seg, data.length, data);
  }
  d.awards.dirty.clear();
}

export async function addNotices(d: Deps, notices: Notice[]): Promise<number> {
  const fresh = notices.filter((n) => {
    const pos = d.live.byUid.get(hash53(n.key));
    return pos === undefined || d.live.published[pos] < dayOf(n.published);
  });
  const unique = [...new Map(fresh.map((n) => [n.key, n])).values()];
  if (!unique.length) return 0;
  const { vectors, neurons } = await embed(
    d.ai,
    unique.map((n) => docText([n.label, n.titleEn ?? n.title].filter(Boolean).join(". "), `${n.title}. ${n.summary}`))
  );
  d.budget.spend("ingest", neurons);
  unique.forEach((n, i) => {
    const uid = hash53(n.key);
    const old = d.live.byUid.get(uid);
    if (old !== undefined) {
      d.store.dropNotice(d.live.id[old]);
      d.live.kill(old);
    }
    const vec = toInt8(vectors[i]);
    const stats = d.awards.n ? d.awards.stats(toCode(vec), NEAR_K, NEAR_DIST) : { count: 0, bids: 0, smeRate: 255, value: 0 };
    const id = d.live.maxId + 1;
    d.live.append({
      id,
      uid,
      deadline: dayOf(n.deadline),
      published: dayOf(n.published),
      value: n.value ?? 0,
      cpv: n.cpv[0] ? Number(n.cpv[0]) : 0,
      country: countryIndex(n.country),
      kind: KINDS.indexOf(n.kind),
      source: SOURCES.indexOf(n.source),
      flags: n.sme ? FLAG_SME : 0,
      bids: Math.min(255, stats.bids),
      smeRate: stats.smeRate,
      nSim: Math.min(255, stats.count),
      vec
    });
    d.store.putNotice(id, n);
  });
  flushLive(d);
  return unique.length;
}

export function stepLive(d: Deps, job: WindowJob): Promise<boolean> {
  const day = today();
  return advance(
    job,
    (from, to, page) => fetchLive(from, to, day, page),
    (rows) => addNotices(d, rows.map((r) => toNotice(r, d.rates, day)).filter((n): n is Notice => n !== null))
  );
}

export function stepAwards(d: Deps, job: WindowJob): Promise<boolean> {
  return advance(
    job,
    (from, to, page) => fetchAwards(from, to, page),
    async (rows) => {
      const drafts = rows.map((r) => toAward(r, d.rates)).filter((a) => a !== null);
      if (!drafts.length) return 0;
      const { vectors, neurons } = await embed(d.ai, drafts.map((a) => docText(a.title, clip(a.body, 500))));
      d.budget.spend("ingest", neurons);
      drafts.forEach((a, i) => d.awards.append({ ...a.rec, code: toCode(vectors[i]) }));
      flushAwards(d);
      return drafts.length;
    }
  );
}
