import { DurableObject } from "cloudflare:workers";
import { embed, queryText } from "./ai/embed";
import { Budget } from "./budget";
import { AwardIndex } from "./index/awards";
import { LiveIndex, type Hit } from "./index/live";
import { FALLBACK, fetchRates, type Rates } from "./ingest/fx";
import { newJob, seed, stepAwards, stepLive, type Deps, type WindowJob } from "./ingest/jobs";
import { dayOf, isoOf, today } from "./lib/util";
import { KINDS, SOURCES, type Env, type Notice } from "./model";
import { buildFilter, type SearchInput } from "./query";
import { SEG_AWARD, SEG_LIVE, Store } from "./store";

interface Jobs {
  live: WindowJob;
  awards: WindowJob;
  fx: number;
  paused?: boolean;
}

export interface Item extends Notice {
  id: number;
  score?: number;
  bids?: number;
  smeRate?: number;
  similar: number;
}

const QUERY_CACHE = 300;

export class Catalog extends DurableObject<Env> {
  private store: Store;
  private live = new LiveIndex();
  private awards = new AwardIndex();
  private budget!: Budget;
  private rates: Rates = FALLBACK;
  private jobs!: Jobs;
  private busy = false;
  private queries = new Map<string, Float32Array>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new Store(ctx.storage.sql);
    ctx.blockConcurrencyWhile(async () => {
      this.store.migrate();
      for (const data of this.store.segments(SEG_LIVE)) this.live.unpack(data);
      for (const data of this.store.segments(SEG_AWARD)) this.awards.unpack(data);
      this.budget = new Budget(this.store);
      this.rates = this.store.get<Rates>("rates") ?? FALLBACK;
      this.jobs = this.store.get<Jobs>("jobs") ?? {
        live: newJob(dayOf("2021-01-01"), today()),
        awards: newJob(dayOf("2026-01-01"), today() - 1),
        fx: 0
      };
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + 2000);
    });
  }

  private deps(): Deps {
    return { ai: this.env.AI, live: this.live, awards: this.awards, store: this.store, budget: this.budget, rates: this.rates };
  }

  async alarm() {
    const delay = await this.tick();
    await this.ctx.storage.setAlarm(Date.now() + delay);
  }

  private nextJob(): WindowJob | null {
    const rows = this.budget.rowsLeft();
    if (!this.budget.allows("ingest")) return null;
    if (this.jobs.live.stack.length && rows >= 300) return this.jobs.live;
    if (this.jobs.awards.stack.length && rows >= 20) return this.jobs.awards;
    return null;
  }

  private async tick(): Promise<number> {
    if (this.busy) return 30000;
    if (this.jobs.paused) return 600000;
    this.busy = true;
    const started = Date.now();
    let failed: WindowJob | null = null;
    try {
      if (Date.now() - this.jobs.fx > 20 * 3600000) {
        try {
          this.rates = await fetchRates();
          this.store.set("rates", this.rates);
        } catch {}
        this.jobs.fx = Date.now();
      }
      seed(this.jobs.live, 2, 0);
      seed(this.jobs.awards, 0, 1);
      for (let steps = 0; steps < 1 && Date.now() - started < 18000; steps++) {
        const job = this.nextJob();
        if (!job) break;
        try {
          await (job === this.jobs.live ? stepLive(this.deps(), job) : stepAwards(this.deps(), job));
          job.fails = 0;
          job.error = undefined;
        } catch (e) {
          job.fails++;
          job.error = String(e).slice(0, 240);
          failed = job;
        }
        this.store.set("jobs", this.jobs);
        this.budget.save();
        if (failed) break;
      }
    } finally {
      this.busy = false;
    }
    if (failed) return Math.min(3600000, 45000 * 2 ** Math.min(6, failed.fails - 1));
    return this.nextJob() ? 3500 : 20 * 60000;
  }

  private item(pos: number, notice: Notice, score?: number): Item {
    const l = this.live;
    return {
      ...notice,
      id: l.id[pos],
      score: score === undefined ? undefined : Math.round(score * 1000) / 1000,
      bids: l.bids[pos] || undefined,
      smeRate: l.smeRate[pos] === 255 ? undefined : l.smeRate[pos],
      similar: l.nSim[pos]
    };
  }

  private items(hits: Hit[]): Item[] {
    const bodies = this.store.notices(hits.map((h) => this.live.id[h.pos]));
    const out: Item[] = [];
    for (const h of hits) {
      const body = bodies.get(this.live.id[h.pos]);
      if (body) out.push(this.item(h.pos, body, h.score));
    }
    return out;
  }

  private async queryVector(q: string): Promise<Float32Array> {
    const key = q.toLowerCase();
    const hit = this.queries.get(key);
    if (hit) return hit;
    const { vectors, neurons } = await embed(this.env.AI, [queryText(q)]);
    this.budget.spend("queries", neurons);
    if (this.queries.size >= QUERY_CACHE) this.queries.delete(this.queries.keys().next().value as string);
    this.queries.set(key, vectors[0]);
    return vectors[0];
  }

  async search(input: SearchInput): Promise<{ total: number; items: Item[] }> {
    const filter = buildFilter(input);
    const limit = input.limit ?? 20;
    if (input.q) {
      const hits = this.live.search(await this.queryVector(input.q), filter, limit);
      return { total: this.live.count(filter), items: this.items(hits) };
    }
    const l = this.live;
    const pool: number[] = [];
    for (let p = 0; p < l.n; p++) if (l.passes(p, filter)) pool.push(p);
    pool.sort((a, b) => l.published[b] - l.published[a] || l.id[b] - l.id[a]);
    return { total: pool.length, items: this.items(pool.slice(0, limit).map((pos) => ({ pos, score: 0 }))).map((i) => ({ ...i, score: undefined })) };
  }

  async status() {
    const l = this.live;
    const day = today();
    let open = 0;
    const bySource: Record<string, number> = {};
    const byKind: Record<string, number> = {};
    for (let p = 0; p < l.n; p++) {
      if (!l.alive(p, day)) continue;
      open++;
      bySource[SOURCES[l.source[p]]] = (bySource[SOURCES[l.source[p]]] ?? 0) + 1;
      byKind[KINDS[l.kind[p]]] = (byKind[KINDS[l.kind[p]]] ?? 0) + 1;
    }
    const job = (j: WindowJob) => ({
      pending: j.stack.length,
      window: j.stack.length ? j.stack[j.stack.length - 1].map(isoOf) : null,
      page: j.page,
      through: isoOf(j.through),
      seen: j.seen,
      added: j.added,
      fails: j.fails,
      error: j.error,
      ok: j.ok ? new Date(j.ok).toISOString() : null
    });
    return {
      open,
      stored: l.n,
      awards: this.awards.n,
      bySource,
      byKind,
      jobs: { live: job(this.jobs.live), awards: job(this.jobs.awards), paused: !!this.jobs.paused },
      usage: this.budget.snapshot(),
      alarm: await this.ctx.storage.getAlarm()
    };
  }

  async control(cmd: string): Promise<unknown> {
    if (cmd === "pause" || cmd === "resume") {
      this.jobs.paused = cmd === "pause";
      this.store.set("jobs", this.jobs);
      if (cmd === "resume") await this.ctx.storage.setAlarm(Date.now() + 500);
    } else if (cmd === "kick") await this.ctx.storage.setAlarm(Date.now() + 500);
    else return { error: "unknown command" };
    return this.status();
  }
}
