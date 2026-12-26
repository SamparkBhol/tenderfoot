import { DurableObject } from "cloudflare:workers";
import { embed, queryText } from "./ai/embed";
import { Budget } from "./budget";
import { AwardIndex } from "./index/awards";
import { FLAG_TITLED, LiveIndex, type Hit } from "./index/live";
import { toCode } from "./index/quant";
import { FALLBACK, fetchRates, type Rates } from "./ingest/fx";
import {
  NEAR_DIST, attempt, due, newFeed, newGrants, newWindow, prune, seed, stepAwards, stepFeed, stepGrants, stepLive,
  type Deps, type FeedJob, type GrantsJob, type Meta, type WindowJob
} from "./ingest/jobs";
import { fetchFtsAward } from "./ingest/ocds";
import { fetchByNumbers, type AwardInfo } from "./ingest/ted";
import { countryCode } from "./lib/geo";
import { dayOf, isoOf, today } from "./lib/util";
import { Limiter } from "./limiter";
import { translateTitles, writeBrief, type Brief } from "./match/brief";
import { cleanDraft, draftFromSite, newId, profileText, type Draft, type Prefs, type Profile } from "./match/profile";
import { DEFAULT_WEIGHTS, rank, type Reason, type Weights } from "./match/rank";
import { readSite, safeUrl } from "./match/site";
import { KINDS, SOURCES, type Env, type Notice } from "./model";
import { buildFilter, queryTerms, termBoost, type SearchInput } from "./query";
import { SEG_AWARD, SEG_LIVE, Store } from "./store";
import { restatChunk } from "./tasks";

interface Jobs {
  live: WindowJob;
  awards: WindowJob;
  fts: FeedJob;
  cf: FeedJob;
  grants: GrantsJob;
  fx: number;
  paused?: boolean;
  restat?: number;
  restatAt?: number;
}

export interface Item extends Notice {
  id: number;
  score?: number;
  sem?: number;
  bids?: number;
  smeRate?: number;
  similar: number;
  reasons?: Reason[];
  saved?: boolean;
  open: boolean;
}

export interface AwardItem {
  pub: string;
  date: string;
  country: string;
  value?: number;
  bids?: number;
  size?: string;
  title?: string;
  buyer?: string;
  winners?: string[];
  url: string;
}

export interface Fail {
  error: string;
  status: number;
}

export interface ProfileInput {
  url?: string;
  text?: string;
  name?: string;
}

export type ProfilePatch = Partial<Draft> & { prefs?: Prefs };

const QUERY_CACHE = 300;
const SIZE_NAMES = ["", "micro", "small", "medium", "large"];
const fail = (status: number, error: string): Fail => ({ status, error });

export class Catalog extends DurableObject<Env> {
  private store: Store;
  private live = new LiveIndex();
  private awards = new AwardIndex();
  private budget!: Budget;
  private rates: Rates = FALLBACK;
  private jobs!: Jobs;
  private weights: Weights = DEFAULT_WEIGHTS;
  private busy = false;
  private translating = new Set<number>();
  private queries = new Map<string, Float32Array>();
  private awardInfo = new Map<string, AwardInfo>();
  private limiter = new Limiter();
  private listed = new Set<number>();
  private listedFull = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new Store(ctx.storage.sql);
    ctx.blockConcurrencyWhile(async () => {
      this.store.migrate();
      for (const data of this.store.segments(SEG_LIVE)) this.live.unpack(data);
      for (const data of this.store.segments(SEG_AWARD)) this.awards.unpack(data);
      this.budget = new Budget(this.store);
      this.rates = this.store.get<Rates>("rates") ?? FALLBACK;
      this.weights = this.store.get<Weights>("weights") ?? DEFAULT_WEIGHTS;
      const saved = this.store.get<Partial<Jobs>>("jobs") ?? {};
      this.jobs = {
        ...saved,
        live: saved.live ?? newWindow(dayOf("2021-01-01"), today()),
        awards: saved.awards ?? newWindow(dayOf("2026-01-01"), today() - 1),
        fts: saved.fts ?? newFeed(365),
        cf: saved.cf ?? newFeed(120),
        grants: saved.grants ?? newGrants(),
        fx: saved.fx ?? 0
      };
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + 2000);
    });
  }

  private deps(): Deps {
    return {
      ai: this.env.AI,
      live: this.live,
      awards: this.awards,
      store: this.store,
      budget: this.budget,
      rates: this.rates,
      persist: () => {
        this.store.set("jobs", this.jobs);
        this.budget.save();
      }
    };
  }

  async alarm() {
    const delay = await this.tick();
    await this.ctx.storage.setAlarm(Date.now() + delay);
  }

  private restatDue(): boolean {
    if (this.jobs.restat !== undefined) return true;
    if (this.jobs.awards.stack.length || !this.awards.n || this.jobs.restatAt === this.awards.n) return false;
    this.jobs.restat = 0;
    return true;
  }

  private async grantsStep(d: Deps): Promise<boolean> {
    if (this.jobs.grants.start === 0) {
      this.listed = new Set();
      this.listedFull = true;
    }
    const state = await stepGrants(d, this.jobs.grants, this.listed);
    if (state === "cycle" && this.listedFull && this.listed.size > 200) prune(d, SOURCES.indexOf("grants"), this.listed);
    return true;
  }

  private ingest(d: Deps): Promise<boolean>[] {
    const j = this.jobs;
    const runs: Promise<boolean>[] = [];
    if (!this.budget.allows("ingest")) return runs;
    const rows = this.budget.rowsLeft();
    const ted = due(j.live) && due(j.awards);
    if (ted && j.live.stack.length && rows >= 300) runs.push(attempt(j.live, () => stepLive(d, j.live)));
    else if (ted && j.awards.stack.length && rows >= 20) runs.push(attempt(j.awards, () => stepAwards(d, j.awards)));
    if (rows < 300) return runs;
    if (due(j.fts)) runs.push(attempt(j.fts, () => stepFeed(d, "fts", j.fts)));
    if (due(j.cf)) runs.push(attempt(j.cf, () => stepFeed(d, "cf", j.cf)));
    if (due(j.grants)) runs.push(attempt(j.grants, () => this.grantsStep(d)));
    return runs;
  }

  private idle(): number {
    const j = this.jobs;
    const wake = Math.min(...[j.live, j.awards, j.fts, j.cf, j.grants].map((m: Meta) => m.rest ?? Infinity));
    return Math.max(5000, Math.min(20 * 60000, wake - Date.now()));
  }

  private async tick(): Promise<number> {
    if (this.busy) return 30000;
    if (this.jobs.paused) return 600000;
    this.busy = true;
    let delay = 20 * 60000;
    try {
      if (Date.now() - this.jobs.fx > 20 * 3600000) {
        try {
          this.rates = await fetchRates();
          this.store.set("rates", this.rates);
        } catch {}
        this.jobs.fx = Date.now();
      }
      const d = this.deps();
      seed(this.jobs.live, 2, 0);
      seed(this.jobs.awards, 0, 1);
      const runs = this.ingest(d);
      if (runs.length) delay = (await Promise.all(runs)).some(Boolean) ? 3500 : 45000;
      else if (this.restatDue()) {
        this.jobs.restat = restatChunk(d, this.jobs.restat ?? 0);
        if (this.jobs.restat >= this.live.n) {
          this.jobs.restat = undefined;
          this.jobs.restatAt = this.awards.n;
        }
        delay = 300;
      } else delay = this.idle();
      d.persist();
    } finally {
      this.busy = false;
    }
    return delay;
  }

  private item(pos: number, notice: Notice): Item {
    const l = this.live;
    return {
      ...notice,
      id: l.id[pos],
      bids: l.bids[pos] || undefined,
      smeRate: l.smeRate[pos] === 255 ? undefined : l.smeRate[pos],
      similar: l.nSim[pos],
      open: l.alive(pos, today())
    };
  }

  private items(hits: Hit[]): Item[] {
    const bodies = this.store.notices(hits.map((h) => this.live.id[h.pos]));
    const out: Item[] = [];
    for (const h of hits) {
      const body = bodies.get(this.live.id[h.pos]);
      if (body) out.push(this.item(h.pos, body));
    }
    return out;
  }

  private async queryVector(text: string): Promise<Float32Array> {
    const key = text.toLowerCase();
    const hit = this.queries.get(key);
    if (hit) return hit;
    const { vectors, neurons } = await embed(this.env.AI, [queryText(text)]);
    this.budget.spend("queries", neurons);
    if (this.queries.size >= QUERY_CACHE) this.queries.delete(this.queries.keys().next().value as string);
    this.queries.set(key, vectors[0]);
    return vectors[0];
  }

  async search(input: SearchInput): Promise<{ total: number; items: Item[] }> {
    const filter = buildFilter(input);
    const limit = input.limit ?? 20;
    const l = this.live;
    if (input.q) {
      const hits = l.search(await this.queryVector(input.q), filter, Math.max(limit, 120));
      const terms = queryTerms(input.q);
      const items = this.items(hits);
      items.forEach((it, i) => {
        it.sem = Math.round(hits[i].score * 1000) / 1000;
        it.score = Math.round((hits[i].score + termBoost(terms, it)) * 1000) / 1000;
      });
      items.sort((x, y) => (y.score ?? 0) - (x.score ?? 0));
      return { total: l.count(filter), items: items.slice(0, limit) };
    }
    const pool: number[] = [];
    for (let p = 0; p < l.n; p++) if (l.passes(p, filter)) pool.push(p);
    pool.sort((a, b) => l.published[b] - l.published[a] || l.id[b] - l.id[a]);
    return { total: pool.length, items: this.items(pool.slice(0, limit).map((pos) => ({ pos, score: 0 }))) };
  }

  private loadProfile(id: string): { profile: Profile; vec: Float32Array } | null {
    if (!/^[a-z0-9]{16,32}$/.test(id)) return null;
    const row = this.store.run<{ body: string; vec: ArrayBuffer }>("SELECT body, vec FROM profile WHERE id = ?", id)[0];
    return row ? { profile: JSON.parse(row.body) as Profile, vec: new Float32Array(row.vec.slice(0)) } : null;
  }

  private async saveProfile(profile: Profile): Promise<void> {
    const { vectors, neurons } = await embed(this.env.AI, [queryText(profileText(profile))]);
    this.budget.spend("profiles", neurons);
    this.store.run(
      "INSERT OR REPLACE INTO profile(id, body, vec, seen) VALUES(?, ?, ?, ?)",
      profile.id,
      JSON.stringify(profile),
      new Uint8Array(vectors[0].buffer),
      today()
    );
  }

  async createProfile(input: ProfileInput, ip: string): Promise<{ profile: Profile } | Fail> {
    if (!this.limiter.allow(`p:${ip}`, 8, 3600000)) return fail(429, "Too many profiles from this address. Try again in an hour.");
    let draft: Draft;
    let url: string | undefined;
    if (input.url) {
      const target = safeUrl(input.url);
      if (!target) return fail(400, "That does not look like a website address.");
      if (!this.budget.allows("profiles")) return fail(503, "The free AI allowance for today is used up. Describe your company in a few sentences instead.");
      const site = await readSite(target).catch(() => null);
      if (!site || site.text.length + site.description.length < 80)
        return fail(422, "That website could not be read. Describe your company in a few sentences instead.");
      const res = await draftFromSite(this.env.AI, site);
      this.budget.spend("profiles", res.neurons);
      draft = res.draft;
      url = site.url;
    } else if (input.text && input.text.trim().length >= 30) {
      draft = cleanDraft({ name: input.name || "My company", summary: input.text, offers: [], sectors: [] });
    } else return fail(400, "Give a website address or a description of at least 30 characters.");
    const profile: Profile = { id: newId(), url, ...draft, prefs: {}, created: Date.now() };
    await this.saveProfile(profile);
    return { profile };
  }

  async profile(id: string): Promise<Profile | null> {
    return this.loadProfile(id)?.profile ?? null;
  }

  async updateProfile(id: string, patch: ProfilePatch): Promise<Profile | null> {
    const row = this.loadProfile(id);
    if (!row) return null;
    const draft = cleanDraft({ ...row.profile, ...patch });
    const prefs: Prefs = patch.prefs
      ? {
          countries: patch.prefs.countries?.filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 40),
          kind: KINDS.includes(patch.prefs.kind as never) ? patch.prefs.kind : undefined,
          minValue: patch.prefs.minValue && patch.prefs.minValue > 0 ? patch.prefs.minValue : undefined,
          maxValue: patch.prefs.maxValue && patch.prefs.maxValue > 0 ? patch.prefs.maxValue : undefined
        }
      : row.profile.prefs;
    const next: Profile = { ...row.profile, ...draft, name: draft.name || row.profile.name, summary: draft.summary || row.profile.summary, prefs };
    if (profileText(next) !== profileText(row.profile)) await this.saveProfile(next);
    else this.store.run("UPDATE profile SET body = ? WHERE id = ?", JSON.stringify(next), id);
    return next;
  }

  private savedSet(id: string): Set<number> {
    return new Set(this.store.run<{ notice: number }>("SELECT notice FROM saved WHERE profile = ?", id).map((r) => r.notice));
  }

  async matches(id: string, input: SearchInput): Promise<{ profile: Profile; total: number; items: Item[] } | null> {
    const row = this.loadProfile(id);
    if (!row) return null;
    const p = row.profile.prefs;
    const merged: SearchInput = {
      ...input,
      countries: input.countries ?? p.countries,
      kind: input.kind ?? p.kind,
      minValue: input.minValue ?? p.minValue,
      maxValue: input.maxValue ?? p.maxValue
    };
    const filter = buildFilter(merged);
    const ranked = rank(this.live, this.awards, row.vec, this.live.search(row.vec, filter, 160), this.weights).slice(0, merged.limit ?? 20);
    const saved = this.savedSet(id);
    const items = this.items(ranked);
    items.forEach((it, i) => {
      it.score = Math.round(ranked[i].score * 1000) / 1000;
      it.sem = Math.round(ranked[i].sem * 1000) / 1000;
      it.reasons = ranked[i].reasons;
      it.saved = saved.has(it.id);
    });
    return { profile: row.profile, total: this.live.count(filter), items };
  }

  async matchText(text: string, input: SearchInput): Promise<{ total: number; items: Item[] }> {
    const filter = buildFilter(input);
    const query = await this.queryVector(text);
    const ranked = rank(this.live, this.awards, query, this.live.search(query, filter, 160), this.weights).slice(0, input.limit ?? 20);
    const items = this.items(ranked);
    items.forEach((it, i) => {
      it.score = Math.round(ranked[i].score * 1000) / 1000;
      it.reasons = ranked[i].reasons;
    });
    return { total: this.live.count(filter), items };
  }

  async titles(ids: number[], ip: string): Promise<Record<number, string>> {
    const out: Record<number, string> = {};
    const l = this.live;
    const known = ids.filter((id) => Number.isInteger(id) && l.byId.has(id)).slice(0, 30);
    const bodies = this.store.notices(known);
    const todo: number[] = [];
    for (const id of known) {
      const body = bodies.get(id);
      const pos = l.byId.get(id)!;
      if (!body) continue;
      if (body.titleEn) out[id] = body.titleEn;
      else if (body.lang !== "eng" && !(l.flags[pos] & FLAG_TITLED) && !this.translating.has(id)) todo.push(id);
    }
    if (!todo.length || !this.budget.allows("translate") || !this.limiter.allow(`t:${ip}`, 40, 3600000)) return out;
    todo.forEach((id) => this.translating.add(id));
    try {
      const res = await translateTitles(this.env.AI, todo.map((id) => bodies.get(id)!.title));
      this.budget.spend("translate", res.neurons);
      todo.forEach((id, i) => {
        const text = res.out[i];
        const pos = l.byId.get(id);
        if (pos === undefined || !text) return;
        const body = bodies.get(id)!;
        if (text.toLowerCase() !== body.title.toLowerCase()) {
          this.store.putNotice(id, { ...body, titleEn: text });
          out[id] = text;
        }
        l.flags[pos] |= FLAG_TITLED;
        l.touch(pos);
      });
      for (const seg of l.dirty) {
        const data = l.pack(seg);
        this.store.putSegment(SEG_LIVE, seg, data.length, data);
      }
      l.dirty.clear();
      this.budget.save();
    } catch {
    } finally {
      todo.forEach((id) => this.translating.delete(id));
    }
    return out;
  }

  async gate(key: string, max: number, windowMs: number): Promise<boolean> {
    return this.limiter.allow(key, max, windowMs);
  }

  async notice(id: number): Promise<{ item: Item; brief: Brief | null } | null> {
    const pos = this.live.byId.get(id);
    if (pos === undefined) return null;
    const body = this.store.notices([id]).get(id);
    if (!body) return null;
    const cached = this.store.run<{ body: string }>("SELECT body FROM brief WHERE id = ?", id)[0];
    return { item: this.item(pos, body), brief: cached ? (JSON.parse(cached.body) as Brief) : null };
  }

  async brief(id: number, ip: string): Promise<{ brief: Brief } | Fail> {
    const found = await this.notice(id);
    if (!found) return fail(404, "Notice not found.");
    if (found.brief) return { brief: found.brief };
    if (!this.limiter.allow(`b:${ip}`, 40, 3600000)) return fail(429, "Too many summaries requested. Try again later.");
    if (!this.budget.allows("briefs")) return fail(503, "The free AI allowance for today is used up. Summaries are back tomorrow.");
    const res = await writeBrief(this.env.AI, found.item);
    this.budget.spend("briefs", res.neurons);
    if (!res.brief) return fail(502, "The summary could not be written for this notice.");
    this.store.run("INSERT OR REPLACE INTO brief(id, body) VALUES(?, ?)", id, JSON.stringify(res.brief));
    return { brief: res.brief };
  }

  async similar(id: number): Promise<{ awards: AwardItem[] } | null> {
    const pos = this.live.byId.get(id);
    if (pos === undefined) return null;
    const a = this.awards;
    const near = a.n ? a.nearest(toCode(this.live.vector(pos)), 8, NEAR_DIST) : [];
    const awards = near.map(({ pos: p }): AwardItem => {
      const uk = a.source[p] === 1;
      const pub = uk ? `${String(a.pub[p]).padStart(6, "0")}-${a.year[p]}` : `${a.pub[p]}-${a.year[p]}`;
      return {
        pub: uk ? `uk:${pub}` : pub,
        date: isoOf(a.date[p]),
        country: countryCode(a.country[p]),
        value: a.value[p] > 0 ? Math.round(a.value[p]) : undefined,
        bids: a.bids[p] || undefined,
        size: SIZE_NAMES[a.size[p]] || undefined,
        url: uk ? `https://www.find-tender.service.gov.uk/Notice/${pub}` : `https://ted.europa.eu/en/notice/-/detail/${pub}`
      };
    });
    if (this.awardInfo.size > 3000) this.awardInfo.clear();
    const missing = awards.filter((x) => !this.awardInfo.has(x.pub)).map((x) => x.pub);
    const ted = missing.filter((x) => !x.startsWith("uk:"));
    const lookups: Promise<void>[] = missing
      .filter((x) => x.startsWith("uk:"))
      .map(async (x) => {
        const info = await fetchFtsAward(x.slice(3)).catch(() => null);
        if (info) this.awardInfo.set(x, { pub: x, ...info });
      });
    if (ted.length)
      lookups.push(
        fetchByNumbers(ted)
          .then((info) => {
            for (const [k, v] of info) this.awardInfo.set(k, v);
          })
          .catch(() => {})
      );
    await Promise.all(lookups);
    for (const x of awards) {
      const info = this.awardInfo.get(x.pub);
      if (info) Object.assign(x, { title: info.title, buyer: info.buyer, winners: info.winners });
    }
    return { awards };
  }

  async save(id: string, notice: number, on: boolean): Promise<boolean> {
    if (!this.loadProfile(id) || !this.live.byId.has(notice)) return false;
    if (on) {
      const count = this.store.run<{ c: number }>("SELECT COUNT(*) AS c FROM saved WHERE profile = ?", id)[0]?.c ?? 0;
      if (count >= 300) return false;
      this.store.run("INSERT OR IGNORE INTO saved(profile, notice, at) VALUES(?, ?, ?)", id, notice, Date.now());
    } else this.store.run("DELETE FROM saved WHERE profile = ? AND notice = ?", id, notice);
    return true;
  }

  async saved(id: string): Promise<{ profile: Profile; items: Item[] } | null> {
    const row = this.loadProfile(id);
    if (!row) return null;
    const ids = this.store.run<{ notice: number }>("SELECT notice FROM saved WHERE profile = ? ORDER BY at DESC", id).map((r) => r.notice);
    const hits = ids.map((n) => this.live.byId.get(n)).filter((p): p is number => p !== undefined).map((pos) => ({ pos, score: 0 }));
    const items = this.items(hits);
    items.forEach((it) => (it.saved = true));
    return { profile: row.profile, items };
  }

  async status() {
    const due = await this.ctx.storage.getAlarm();
    if (due === null || due < Date.now() - 90000) await this.ctx.storage.setAlarm(Date.now() + 500);
    const l = this.live;
    const day = today();
    let open = 0;
    let titled = 0;
    const bySource: Record<string, number> = {};
    const byKind: Record<string, number> = {};
    for (let p = 0; p < l.n; p++) {
      if (!l.alive(p, day)) continue;
      open++;
      if (l.flags[p] & FLAG_TITLED) titled++;
      bySource[SOURCES[l.source[p]]] = (bySource[SOURCES[l.source[p]]] ?? 0) + 1;
      byKind[KINDS[l.kind[p]]] = (byKind[KINDS[l.kind[p]]] ?? 0) + 1;
    }
    const meta = (j: Meta) => ({
      seen: j.seen,
      added: j.added,
      fails: j.fails,
      error: j.error ?? null,
      ok: j.ok ? new Date(j.ok).toISOString() : null,
      rest: j.rest && j.rest > Date.now() ? new Date(j.rest).toISOString() : null
    });
    const job = (j: WindowJob) => ({
      pending: j.stack.length,
      window: j.stack.length ? j.stack[j.stack.length - 1].map(isoOf) : null,
      page: j.page,
      through: isoOf(j.through),
      ...meta(j)
    });
    const feed = (j: FeedJob) => ({ from: j.from, paging: !!j.next, ...meta(j) });
    return {
      open,
      stored: l.n,
      titled,
      awards: this.awards.n,
      bySource,
      byKind,
      jobs: {
        live: job(this.jobs.live),
        awards: job(this.jobs.awards),
        fts: feed(this.jobs.fts),
        cf: feed(this.jobs.cf),
        grants: { start: this.jobs.grants.start, ...meta(this.jobs.grants) },
        restat: this.jobs.restat ?? null,
        paused: !!this.jobs.paused
      },
      usage: this.budget.snapshot(),
      alarm: await this.ctx.storage.getAlarm()
    };
  }

  async control(cmd: string, arg?: { model?: string; titles?: string[]; extra?: Record<string, unknown> }): Promise<unknown> {
    if (cmd === "pause" || cmd === "resume") this.jobs.paused = cmd === "pause";
    else if (cmd === "rescan") this.jobs.live = { ...newWindow(dayOf("2021-01-01"), today()), added: this.jobs.live.added };
    else if (cmd === "restat") this.jobs.restat = 0;
    else if (cmd === "titles") {
      const res = await translateTitles(this.env.AI, arg?.titles ?? [], arg?.model, arg?.extra);
      this.budget.spend("translate", res.neurons);
      return { neurons: res.neurons, out: res.out, raw: res.raw };
    } else if (cmd !== "kick") return { error: "unknown command" };
    this.store.set("jobs", this.jobs);
    if (cmd !== "pause") await this.ctx.storage.setAlarm(Date.now() + 500);
    return this.status();
  }

  async setWeights(w: Weights): Promise<Weights> {
    this.weights = { ...DEFAULT_WEIGHTS, ...w };
    this.store.set("weights", this.weights);
    return this.weights;
  }

  async segment(kind: number, seg: number): Promise<Uint8Array | null> {
    const index = kind === SEG_LIVE ? this.live : this.awards;
    const data = index.pack(seg);
    return data.length ? data : null;
  }
}
