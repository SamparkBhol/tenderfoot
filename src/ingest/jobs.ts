import { docText, embed } from "../ai/embed";
import type { Budget } from "../budget";
import type { AwardIndex } from "../index/awards";
import { FLAG_SME, FLAG_TITLED, type LiveIndex } from "../index/live";
import { toCode, toInt8 } from "../index/quant";
import { countryIndex } from "../lib/geo";
import { clip, dayOf, hash53, today } from "../lib/util";
import { KINDS, SOURCES, type Notice } from "../model";
import { SEG_AWARD, SEG_LIVE, type Store } from "../store";
import type { Rates } from "./fx";
import { Later, type OpenFeed } from "./open";
import { GRANTS_PAGE, grantNotice, searchGrants } from "./grants";
import { FEEDS, fetchOcds, ocdsAward, ocdsNotice, type FeedId } from "./ocds";
import { TED_PAGE, TED_WINDOW, fetchAwards, fetchLive, toAward, toNotice, type AwardDraft, type TedPage } from "./ted";

export const NEAR_K = 60;
export const NEAR_DIST = 96;

export interface Meta {
  seen: number;
  added: number;
  fails: number;
  error?: string;
  ok?: number;
  rest?: number;
}

export interface WindowJob extends Meta {
  stack: [number, number][];
  page: number;
  through: number;
}

export interface FeedJob extends Meta {
  from: string;
  mark?: string;
  next?: string;
}

export interface OpenJob extends Meta {
  cursor?: string;
}

export interface GrantsJob extends Meta {
  start: number;
}

export interface Deps {
  ai: Ai;
  live: LiveIndex;
  awards: AwardIndex;
  store: Store;
  budget: Budget;
  rates: Rates;
  persist: () => void;
  moved: (from: number, to: number, before: Notice | undefined, after: Notice) => void;
}

interface Prepared {
  notices: Notice[];
  vectors: Float32Array[];
}

const present = <T>(v: T | null | undefined): v is T => v != null;
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19);

export const due = (job: Meta) => !job.rest || Date.now() >= job.rest;

export function newWindow(from: number, to: number): WindowJob {
  return { stack: [[from, to]], page: 1, through: to, seen: 0, added: 0, fails: 0 };
}

export function newFeed(daysBack: number): FeedJob {
  return { from: stamp(Date.now() - daysBack * 86400000), seen: 0, added: 0, fails: 0 };
}

export function newGrants(): GrantsJob {
  return { start: 0, seen: 0, added: 0, fails: 0 };
}

export function seed(job: WindowJob, overlap: number, lag: number) {
  const end = today() - lag;
  if (job.stack.length || end <= job.through) return;
  job.stack.push([job.through + 1 - overlap, end]);
  job.through = end;
  job.page = 1;
}

export async function attempt(job: Meta, run: () => Promise<boolean>): Promise<boolean> {
  try {
    const worked = await run();
    job.fails = 0;
    job.error = undefined;
    return worked;
  } catch (e) {
    job.fails++;
    job.error = String(e).slice(0, 240);
    job.rest = Date.now() + Math.max(e instanceof Later ? e.wait : 0, Math.min(3600000, 45000 * 2 ** Math.min(6, job.fails - 1)));
    return false;
  }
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

async function prepare(d: Deps, notices: Notice[]): Promise<Prepared> {
  const fresh = notices.filter((n) => {
    const pos = d.live.byUid.get(hash53(n.key));
    return pos === undefined || d.live.published[pos] < dayOf(n.published);
  });
  const unique = [...new Map(fresh.map((n) => [n.key, n])).values()];
  if (!unique.length) return { notices: [], vectors: [] };
  const { vectors, neurons } = await embed(
    d.ai,
    unique.map((n) => docText([n.label, n.titleEn ?? n.title].filter(Boolean).join(". "), `${n.title}. ${n.summary}`))
  );
  d.budget.spend("ingest", neurons);
  return { notices: unique, vectors };
}

function commit(d: Deps, p: Prepared): number {
  p.notices.forEach((n, i) => {
    const uid = hash53(n.key);
    const old = d.live.byUid.get(uid);
    const oldId = old === undefined ? undefined : d.live.id[old];
    const before = oldId === undefined ? undefined : d.store.notices([oldId]).get(oldId);
    if (old !== undefined && oldId !== undefined) {
      d.store.dropNotice(oldId);
      d.live.kill(old);
    }
    const vec = toInt8(p.vectors[i]);
    const stats = d.awards.n ? d.awards.stats(toCode(vec), NEAR_K, NEAR_DIST) : { count: 0, bids: 0, smeRate: 255, value: 0 };
    const id = d.live.maxId + 1;
    d.live.append({
      id,
      uid,
      deadline: dayOf(n.deadline ?? n.until),
      published: dayOf(n.published),
      value: n.value ?? 0,
      cpv: n.cpv[0] ? Number(n.cpv[0]) : 0,
      country: countryIndex(n.country),
      kind: KINDS.indexOf(n.kind),
      source: SOURCES.indexOf(n.source),
      flags: (n.sme ? FLAG_SME : 0) | (n.lang === "eng" ? FLAG_TITLED : 0),
      bids: Math.min(255, stats.bids),
      smeRate: stats.smeRate,
      nSim: Math.min(255, stats.count),
      vec
    });
    d.store.putNotice(id, before?.titleEn && before.title === n.title ? { ...n, titleEn: before.titleEn } : n);
    if (oldId !== undefined) d.moved(oldId, id, before, n);
  });
  if (p.notices.length) flushLive(d);
  return p.notices.length;
}

async function prepareAwards(d: Deps, drafts: AwardDraft[]): Promise<Float32Array[]> {
  if (!drafts.length) return [];
  const { vectors, neurons } = await embed(d.ai, drafts.map((a) => docText(a.title, clip(a.body, 500))));
  d.budget.spend("ingest", neurons);
  return vectors;
}

function commitAwards(d: Deps, drafts: AwardDraft[], vectors: Float32Array[]): number {
  drafts.forEach((a, i) => d.awards.append({ ...a.rec, code: toCode(vectors[i]) }));
  if (drafts.length) flushAwards(d);
  return drafts.length;
}

async function advance(
  d: Deps,
  job: WindowJob,
  load: (from: number, to: number, page: number) => Promise<TedPage>,
  handle: (rows: Record<string, unknown>[]) => Promise<() => number>
): Promise<boolean> {
  const top = job.stack[job.stack.length - 1];
  if (!top) return false;
  const [from, to] = top;
  const page = await load(from, to, job.page);
  if (job.page === 1 && page.total > TED_WINDOW && to > from) {
    const mid = (from + to) >> 1;
    job.stack.pop();
    job.stack.push([from, mid], [mid + 1, to]);
    d.persist();
    return true;
  }
  const write = await handle(page.notices);
  job.added += write();
  job.seen += page.notices.length;
  if (!page.notices.length || job.page * TED_PAGE >= Math.min(page.total, TED_WINDOW)) {
    job.stack.pop();
    job.page = 1;
  } else job.page++;
  job.ok = Date.now();
  d.persist();
  return true;
}

export function stepLive(d: Deps, job: WindowJob): Promise<boolean> {
  const day = today();
  return advance(
    d,
    job,
    (from, to, page) => fetchLive(from, to, day, page),
    async (rows) => {
      const prepared = await prepare(d, rows.map((r) => toNotice(r, d.rates, day)).filter(present));
      return () => commit(d, prepared);
    }
  );
}

export function stepAwards(d: Deps, job: WindowJob): Promise<boolean> {
  return advance(d, job, fetchAwards, async (rows) => {
    const drafts = rows.map((r) => toAward(r, d.rates)).filter(present);
    const vectors = await prepareAwards(d, drafts);
    return () => commitAwards(d, drafts, vectors);
  });
}

export async function stepFeed(d: Deps, feed: FeedId, job: FeedJob): Promise<boolean> {
  if (!job.next) job.mark = stamp(Date.now() - 600000);
  const page = await fetchOcds(job.next ?? FEEDS[feed].start(job.from));
  const day = today();
  const drafts = feed === "fts" ? page.releases.map((r) => ocdsAward(r, d.rates)).filter(present) : [];
  const vectors = await prepareAwards(d, drafts);
  const prepared = await prepare(d, page.releases.map((r) => ocdsNotice(feed, r, d.rates, day)).filter(present));
  job.added += commitAwards(d, drafts, vectors) + commit(d, prepared);
  job.seen += page.releases.length;
  if (page.next && page.releases.length) job.next = page.next;
  else {
    job.next = undefined;
    job.from = job.mark ?? job.from;
    job.rest = Date.now() + 2 * 3600000;
  }
  job.ok = Date.now();
  d.persist();
  return true;
}

export async function stepGrants(d: Deps, job: GrantsJob, listed: Set<number>): Promise<"more" | "cycle"> {
  const page = await searchGrants(job.start);
  const uid = (id: string) => hash53(`grants:${id}`);
  for (const h of page.hits) listed.add(uid(h.id));
  const fresh = page.hits.filter((h) => !d.live.byUid.has(uid(h.id))).slice(0, 8);
  const notices = (await Promise.all(fresh.map((h) => grantNotice(h, d.rates).catch(() => null)))).filter(present);
  const prepared = await prepare(d, notices);
  job.added += commit(d, prepared);
  const left = page.hits.filter((h) => !d.live.byUid.has(uid(h.id))).length;
  if (!left || !notices.length) {
    job.start += GRANTS_PAGE;
    job.seen += page.hits.length;
  }
  const cycle = !page.hits.length || job.start >= page.total;
  if (cycle) {
    job.start = 0;
    job.rest = Date.now() + 12 * 3600000;
  }
  job.ok = Date.now();
  d.persist();
  return cycle ? "cycle" : "more";
}

export function prune(d: Deps, source: number, keep: Set<number>): number {
  let dropped = 0;
  for (let p = 0; p < d.live.n; p++) {
    if (d.live.source[p] !== source || d.live.flags[p] & 2 || keep.has(d.live.uid[p])) continue;
    d.store.dropNotice(d.live.id[p]);
    d.live.kill(p);
    dropped++;
  }
  if (dropped) flushLive(d);
  return dropped;
}

export const newOpen = (): OpenJob => ({ seen: 0, added: 0, fails: 0 });

export async function stepOpen(d: Deps, feed: OpenFeed, job: OpenJob): Promise<boolean> {
  const step = await feed.step(job.cursor, today(), d.rates);
  const prepared = await prepare(d, step.notices);
  job.added += commit(d, prepared);
  job.seen += step.seen;
  job.cursor = step.next;
  if (!step.next) job.rest = Date.now() + feed.hours * 3600000;
  else if (feed.gap) job.rest = Date.now() + feed.gap;
  job.ok = Date.now();
  d.persist();
  return true;
}
