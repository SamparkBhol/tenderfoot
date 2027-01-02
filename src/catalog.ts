import { DurableObject } from "cloudflare:workers";
import { embed, queryText } from "./ai/embed";
import { Budget, LIMITS } from "./budget";
import { AwardIndex } from "./index/awards";
import { FLAG_TITLED, LiveIndex, type Hit } from "./index/live";
import { DIM, toCode } from "./index/quant";
import { FALLBACK, fetchRates, type Rates } from "./ingest/fx";
import {
  NEAR_DIST, attempt, due, newFeed, newGrants, newOpen, newWindow, prune, seed, stepAwards, stepFeed, stepGrants, stepLive, stepOpen,
  type Deps, type FeedJob, type GrantsJob, type Meta, type OpenJob, type WindowJob
} from "./ingest/jobs";
import { fetchFtsAward } from "./ingest/ocds";
import { OPEN_FEEDS as WORLD_FEEDS } from "./ingest/open";
import { PACIFIC_FEEDS } from "./ingest/pacific";
import { BidDesk } from "./bid/desk";
import type { Bid, BidCard, Need, Proof } from "./bid/types";
import { fetchByNumbers, type AwardInfo } from "./ingest/ted";
import { REGIONS, countryCode } from "./lib/geo";
import { clip, dayOf, isoOf, today } from "./lib/util";
import { Limiter } from "./limiter";
import { translateTitles, writeBrief, type Brief } from "./match/brief";
import {
  cleanDraft, cleanFacts, draftFromSite, draftFromText, newId, normalise, queryTexts, revision,
  type Draft, type Facts, type Prefs, type Profile
} from "./match/profile";
import { Desk, POSSIBLE, STRONG, fitScore, type Fit, type Progress } from "./match/desk";
import { direction, similarAwards, type Direction } from "./match/direction";
import { retrieve } from "./match/retrieve";
import { analyse, outline, type Partner, type Run } from "./agent/analyst";
import { readSite, safeUrl } from "./match/site";
import { KINDS, SOURCES, type Env, type Notice, type SourceId } from "./model";
import { buildFilter, queryTerms, termBoost, type SearchInput } from "./query";
import { SEG_AWARD, SEG_LIVE, Store } from "./store";
import { restatChunk } from "./tasks";

const OPEN_FEEDS = { ...WORLD_FEEDS, ...PACIFIC_FEEDS };
const SHORTLIST = 60;
const UNREAD = 12;
const NIGHTLY = 24;
const RUN_LIMIT = 180000;

interface Jobs {
  live: WindowJob;
  awards: WindowJob;
  fts: FeedJob;
  cf: FeedJob;
  grants: GrantsJob;
  open: Partial<Record<SourceId, OpenJob>>;
  fx: number;
  paused?: boolean;
  restat?: number;
  restatAt?: number;
}

export interface Item extends Notice {
  id: number;
  fit?: number;
  strong?: boolean;
  fresh?: boolean;
  bids?: number;
  smeRate?: number;
  similar: number;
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

export type ProfilePatch = Partial<Draft> & { prefs?: Prefs; watch?: boolean };

export interface Change {
  notice: number;
  at: number;
  title: string;
  what: string;
}

export interface Matches {
  profile: Profile;
  total: number;
  items: Item[];
  progress: Progress;
  changes: Change[];
  unread: Item[];
}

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
  private desk!: Desk;
  private bids!: BidDesk;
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
      this.desk = new Desk(env.AI, this.live, this.store, this.budget);
      this.bids = new BidDesk(env.AI, this.store, this.budget);
      const saved = this.store.get<Partial<Jobs>>("jobs") ?? {};
      this.jobs = {
        ...saved,
        live: saved.live ?? newWindow(dayOf("2021-01-01"), today()),
        awards: saved.awards ?? newWindow(dayOf("2026-01-01"), today() - 1),
        fts: saved.fts ?? newFeed(365),
        cf: saved.cf ?? newFeed(120),
        grants: saved.grants ?? newGrants(),
        open: saved.open ?? {},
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
      },
      moved: (from, to, before, after) => this.moved(from, to, before, after)
    };
  }

  private moved(from: number, to: number, before: Notice | undefined, after: Notice) {
    const holders = this.store.run<{ profile: string }>("SELECT profile FROM saved WHERE notice = ?", from);
    const notes: string[] = [];
    if (before && before.deadline !== after.deadline) notes.push(after.deadline ? `The deadline is now ${after.deadline}` : "The deadline was removed");
    if (before && before.value !== after.value && after.value) notes.push(`The value is now about EUR ${after.value.toLocaleString("en")}`);
    if (before && !notes.length && before.summary !== after.summary) notes.push("The description was changed");
    for (const h of holders) {
      this.store.run("UPDATE OR REPLACE saved SET notice = ? WHERE profile = ? AND notice = ?", to, h.profile, from);
      if (notes.length)
        this.store.run(
          "INSERT OR REPLACE INTO change(profile, notice, at, body) VALUES(?, ?, ?, ?)",
          h.profile,
          to,
          Date.now(),
          JSON.stringify({ title: after.titleEn ?? before?.titleEn ?? after.title, what: notes.join(". ") })
        );
    }
    this.store.run("UPDATE bid SET notice = ? WHERE notice = ?", to, from);
    for (const t of ["fit", "vote", "found", "run"]) this.store.run(`UPDATE OR REPLACE ${t} SET notice = ? WHERE notice = ?`, to, from);
    this.store.run("DELETE FROM brief WHERE id = ?", from);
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
    for (const [id, feed] of Object.entries(OPEN_FEEDS) as [SourceId, NonNullable<(typeof OPEN_FEEDS)[SourceId]>][]) {
      const job = (j.open[id] ??= newOpen());
      if (!due(job) || runs.length >= 4) continue;
      runs.push(attempt(job, () => stepOpen(d, feed, job)));
    }
    return runs;
  }

  private idle(): number {
    const j = this.jobs;
    const now = Date.now();
    const waits = [j.live, j.awards, j.fts, j.cf, j.grants, ...Object.values(j.open)].map((m: Meta) => (m.rest ?? 0) - now).filter((ms) => ms > 0);
    return Math.max(5000, Math.min(20 * 60000, ...waits));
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
      } else delay = (await this.bids.resume().catch(() => false)) || (await this.scout().catch(() => false)) ? 2000 : this.idle();
      d.persist();
    } finally {
      this.busy = false;
    }
    return delay;
  }

  private async scout(): Promise<boolean> {
    const day = today();
    if (!this.budget.allows("matches") || this.live.maxId === 0) return false;
    const rows = this.store.run<{ id: string; body: string; vec: ArrayBuffer }>("SELECT id, body, vec FROM profile WHERE seen >= ?", day - 45);
    for (const row of rows) {
      const profile = normalise(JSON.parse(row.body) as Profile);
      if (profile.pending) {
        const filter = buildFilter(profile.prefs);
        const fits = this.desk.fits(profile);
        const left = retrieve(this.live, this.vectors(row.vec), filter, SHORTLIST).filter((c) => !fits.has(c.id)).map((c) => c.id);
        await this.desk.read(profile, left);
        const now = this.loadProfile(profile.id)?.profile ?? profile;
        this.store.run("UPDATE profile SET body = ? WHERE id = ?", JSON.stringify({ ...now, pending: undefined }), profile.id);
        return true;
      }
      if (!profile.watch || profile.scoutDay === day || profile.scoutId === undefined) continue;
      const after = profile.scoutId;
      const picks = after >= this.live.maxId ? [] : retrieve(this.live, this.vectors(row.vec), { ...buildFilter(profile.prefs), afterId: after }, NIGHTLY, 12);
      if (picks.length) {
        await this.desk.read(profile, picks.map((c) => c.id));
        const fits = this.desk.fits(profile);
        for (const c of picks) {
          const f = fits.get(c.id);
          if (f && fitScore(f) >= POSSIBLE) this.store.run("INSERT OR IGNORE INTO found(profile, notice, at) VALUES(?, ?, ?)", profile.id, c.id, Date.now());
        }
      }
      const fresh = this.loadProfile(profile.id)?.profile ?? profile;
      this.store.run("UPDATE profile SET body = ? WHERE id = ?", JSON.stringify({ ...fresh, scoutId: this.live.maxId, scoutDay: day }), profile.id);
      return true;
    }
    return false;
  }

  private vectors(blob: ArrayBuffer): Float32Array {
    return new Float32Array(blob.slice(0));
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
      const score = new Map(hits.map((h) => [l.id[h.pos], h.score]));
      const items = this.items(hits);
      const order = new Map(items.map((it) => [it.id, (score.get(it.id) ?? 0) + termBoost(terms, it)]));
      items.sort((x, y) => (order.get(y.id) ?? 0) - (order.get(x.id) ?? 0));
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
    return row ? { profile: normalise(JSON.parse(row.body) as Profile), vec: this.vectors(row.vec) } : null;
  }

  private async saveProfile(profile: Profile): Promise<void> {
    const texts = queryTexts(profile);
    const { vectors, neurons } = await embed(this.env.AI, texts.map(queryText));
    this.budget.spend("profiles", neurons);
    const all = new Float32Array(vectors.length * DIM);
    vectors.forEach((v, i) => all.set(v, i * DIM));
    this.store.run(
      "INSERT OR REPLACE INTO profile(id, body, vec, seen) VALUES(?, ?, ?, ?)",
      profile.id,
      JSON.stringify(profile),
      new Uint8Array(all.buffer),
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
      if (!this.budget.allows("profiles")) return fail(503, "Websites can be read again from {reset}. Describe your company in a few sentences instead, that works now.");
      const site = await readSite(target).catch(() => null);
      if (!site || site.text.length + site.description.length < 80)
        return fail(422, "That website could not be read. Describe your company in a few sentences instead.");
      const res = await draftFromSite(this.env.AI, site);
      this.budget.spend("profiles", res.neurons);
      draft = res.draft;
      url = site.url;
    } else if (input.text && input.text.trim().length >= 30) {
      if (this.budget.allows("profiles")) {
        const res = await draftFromText(this.env.AI, clip(input.name ?? "", 80), input.text);
        this.budget.spend("profiles", res.neurons);
        draft = res.draft;
      } else draft = cleanDraft({ name: input.name || "My company", summary: input.text });
    } else return fail(400, "Give a website address or a description of at least 30 characters.");
    const profile: Profile = { id: newId(), url, ...draft, facts: {}, hints: draft.facts, prefs: {}, created: Date.now(), watch: true, scoutId: this.live.maxId, scoutDay: today() };
    await this.saveProfile(profile);
    return { profile };
  }

  async profile(id: string): Promise<Profile | null> {
    return this.loadProfile(id)?.profile ?? null;
  }

  async updateProfile(id: string, patch: ProfilePatch): Promise<Profile | null> {
    const row = this.loadProfile(id);
    if (!row) return null;
    const draft = cleanDraft({ ...row.profile, ...patch, facts: patch.facts ? { ...row.profile.facts, ...cleanFacts(patch.facts) } : row.profile.facts });
    if (patch.facts) for (const [k, v] of Object.entries(patch.facts)) if (!v) delete draft.facts[k as keyof Facts];
    if (patch.offers || patch.summary) draft.titles = patch.titles ? draft.titles : row.profile.titles;
    const prefs: Prefs = patch.prefs
      ? {
          countries: patch.prefs.countries?.filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 40),
          kind: KINDS.includes(patch.prefs.kind as never) ? patch.prefs.kind : undefined,
          minValue: patch.prefs.minValue && patch.prefs.minValue > 0 ? patch.prefs.minValue : undefined,
          maxValue: patch.prefs.maxValue && patch.prefs.maxValue > 0 ? patch.prefs.maxValue : undefined
        }
      : row.profile.prefs;
    const next: Profile = { ...row.profile, ...draft, name: draft.name || row.profile.name, summary: draft.summary || row.profile.summary, prefs, watch: patch.watch ?? row.profile.watch };
    if (revision(next) !== revision(row.profile)) await this.saveProfile(next);
    else this.store.run("UPDATE profile SET body = ? WHERE id = ?", JSON.stringify(next), id);
    return next;
  }

  private savedSet(id: string): Set<number> {
    return new Set(this.store.run<{ notice: number }>("SELECT notice FROM saved WHERE profile = ?", id).map((r) => r.notice));
  }

  private decorated(id: string, list: { pos: number; fit?: Fit }[]): Item[] {
    const saved = this.savedSet(id);
    const fresh = new Set(this.store.run<{ notice: number }>("SELECT notice FROM found WHERE profile = ? AND at > ?", id, Date.now() - 7 * 86400000).map((r) => r.notice));
    const bodies = this.store.notices(list.map((x) => this.live.id[x.pos]));
    const seen = new Set<string>();
    const out: Item[] = [];
    for (const { pos, fit } of list) {
      const body = bodies.get(this.live.id[pos]);
      if (!body) continue;
      const key = `${body.title}|${body.buyer}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const it = this.item(pos, body);
      if (fit) {
        it.fit = Math.round(fitScore(fit) * 100) / 100;
        it.strong = fitScore(fit) >= STRONG;
      }
      it.saved = saved.has(it.id);
      it.fresh = fresh.has(it.id);
      out.push(it);
    }
    return out;
  }

  private merged(profile: Profile, input: SearchInput): SearchInput {
    const p = profile.prefs;
    return {
      ...input,
      countries: input.countries ?? p.countries,
      kind: input.kind ?? p.kind,
      minValue: input.minValue ?? p.minValue,
      maxValue: input.maxValue ?? p.maxValue
    };
  }

  private changes(id: string): Change[] {
    return this.store
      .run<{ notice: number; at: number; body: string }>("SELECT notice, at, body FROM change WHERE profile = ? AND at > ? ORDER BY at DESC LIMIT 10", id, Date.now() - 21 * 86400000)
      .map((r) => ({ notice: r.notice, at: r.at, ...(JSON.parse(r.body) as { title: string; what: string }) }));
  }

  private async upgrade(profile: Profile): Promise<void> {
    const text = [profile.summary, profile.offers.length ? `It sells ${profile.offers.map((o) => o.what).join("; ")}.` : ""].join(" ");
    const res = await draftFromText(this.env.AI, profile.name, text).catch(() => null);
    if (!res) return;
    this.budget.spend("profiles", res.neurons);
    if (!res.draft.titles.length) return;
    await this.saveProfile({ ...profile, ...res.draft, name: profile.name, summary: profile.summary, facts: profile.facts, hints: profile.hints, scoutId: profile.scoutId ?? this.live.maxId, scoutDay: profile.scoutDay ?? today() });
  }

  async matches(id: string, input: SearchInput): Promise<Matches | null> {
    let row = this.loadProfile(id);
    if (row && !row.profile.titles.length && this.budget.allows("profiles")) {
      await this.upgrade(row.profile);
      row = this.loadProfile(id);
    }
    if (!row) return null;
    const { profile, vec } = row;
    const filter = buildFilter(this.merged(profile, input));
    const fits = this.desk.fits(profile);
    const rejected = this.desk.rejected(id);
    const shortlist = retrieve(this.live, vec, filter, SHORTLIST);
    const todo = shortlist.filter((c) => !fits.has(c.id) && !rejected.has(c.id)).map((c) => c.id);
    if (todo.length) this.ctx.waitUntil(this.desk.read(profile, todo).catch(() => {}));
    const list: { pos: number; fit: Fit }[] = [];
    for (const [notice, fit] of fits) {
      const pos = this.live.byId.get(notice);
      if (pos !== undefined && !rejected.has(notice) && fitScore(fit) >= POSSIBLE && this.live.passes(pos, filter)) list.push({ pos, fit });
    }
    list.sort((a, b) => fitScore(b.fit) - fitScore(a.fit));
    this.store.run("UPDATE profile SET seen = ? WHERE id = ? AND seen < ?", today(), id, today());
    const progress = this.desk.progress(id, todo.length);
    const waiting = progress.paused ? shortlist.filter((c) => !fits.has(c.id) && !rejected.has(c.id)).slice(0, UNREAD) : [];
    if (progress.paused && profile.pending !== true) this.store.run("UPDATE profile SET body = ? WHERE id = ?", JSON.stringify({ ...profile, pending: true }), id);
    return {
      profile,
      total: this.live.count(filter),
      items: this.decorated(id, list.slice(0, input.limit ?? 50)),
      unread: this.decorated(id, waiting.map((c) => ({ pos: c.pos }))),
      progress,
      changes: this.changes(id)
    };
  }

  async vote(id: string, notice: number, no: boolean): Promise<boolean> {
    const pos = this.live.byId.get(notice);
    if (!this.loadProfile(id) || pos === undefined) return false;
    if (no) {
      const body = this.store.notices([notice]).get(notice);
      this.store.run("INSERT OR REPLACE INTO vote(profile, notice, title, at) VALUES(?, ?, ?, ?)", id, notice, clip(body?.titleEn ?? body?.title ?? "", 140), Date.now());
    } else this.store.run("DELETE FROM vote WHERE profile = ? AND notice = ?", id, notice);
    return true;
  }

  async direction(id: string): Promise<(Direction & { profile: Profile; from: number }) | null> {
    const row = this.loadProfile(id);
    if (!row) return null;
    const fits = [...this.desk.fits(row.profile)].filter(([, f]) => fitScore(f) >= POSSIBLE).sort((a, b) => fitScore(b[1]) - fitScore(a[1]));
    const positions = fits.map(([n]) => this.live.byId.get(n)).filter((p): p is number => p !== undefined).slice(0, 14);
    const open = new Map<string, number>();
    const day = today();
    for (const p of positions) if (this.live.alive(p, day)) open.set(countryCode(this.live.country[p]), (open.get(countryCode(this.live.country[p])) ?? 0) + 1);
    const bodies = this.store.notices(positions.map((p) => this.live.id[p]));
    const d = await direction(this.awards, positions.map((p) => ({ vec: this.live.vector(p), cpv: bodies.get(this.live.id[p])?.cpv ?? [] })), open);
    return { ...d, profile: row.profile, from: positions.length };
  }

  private async winners(notice: number, country: string): Promise<Partner[]> {
    const pos = this.live.byId.get(notice);
    if (pos === undefined || !this.awards.n) return [];
    const a = this.awards;
    const body = this.store.notices([notice]).get(notice);
    const near = similarAwards(a, [{ vec: this.live.vector(pos), cpv: body?.cpv ?? [] }])
      .filter((p) => a.source[p] === 0 && a.winners[p * 3] && !a.winners[p * 3 + 1])
      .map((p) => ({ pos: p }));
    const local = near.filter(({ pos: p }) => countryCode(a.country[p]) === country);
    const picks: number[] = [];
    const seen = new Set<number>();
    for (const { pos: p } of [...local, ...near]) {
      if (seen.has(a.winners[p * 3]) || picks.length >= 6) continue;
      seen.add(a.winners[p * 3]);
      picks.push(p);
    }
    const pub = (p: number) => `${a.pub[p]}-${a.year[p]}`;
    const info = await fetchByNumbers(picks.map(pub));
    return picks.flatMap((p) => {
      const i = info.get(pub(p));
      return i?.winners[0]
        ? [{ name: i.winners[0], title: i.title, country: countryCode(a.country[p]), size: SIZE_NAMES[a.size[p]] || undefined, url: `https://ted.europa.eu/en/notice/-/detail/${pub(p)}` }]
        : [];
    });
  }

  private loadRun(id: string, notice: number): Run | null {
    const row = this.store.run<{ body: string }>("SELECT body FROM run WHERE profile = ? AND notice = ?", id, notice)[0];
    if (!row) return null;
    const run = JSON.parse(row.body) as Run;
    if (run.state === "running" && Date.now() - run.started > RUN_LIMIT) return { ...run, state: "failed", error: "The review stopped before it finished. Start it again." };
    return run;
  }

  async review(id: string, notice: number): Promise<Run | null> {
    return this.loadRun(id, notice);
  }

  async startReview(id: string, notice: number, ip: string): Promise<Run | Fail> {
    const row = this.loadProfile(id);
    const found = await this.notice(notice);
    if (!row || !found) return fail(404, "Notice not found.");
    const current = this.loadRun(id, notice);
    if (current?.state === "running") return current;
    if (!this.limiter.allow(`r:${ip}`, 12, 3600000)) return fail(429, "Too many reviews from this address. Try again in an hour.");
    if (!this.budget.allows("agents")) return fail(503, "All of today's reviews are taken. New ones open at {reset}. You can still start the bid and work through its documents now.");
    const run: Run = { state: "running", started: Date.now(), steps: [], risks: [], requirements: [], questions: [], partners: [], plan: [], languages: [], official: false, neurons: 0 };
    const save = (r: Run) => this.store.run("INSERT OR REPLACE INTO run(profile, notice, at, body) VALUES(?, ?, ?, ?)", id, notice, Date.now(), JSON.stringify(r));
    save(run);
    const work = analyse(
      { ai: this.env.AI, bids: found.item.bids ?? 0, winners: (country) => this.winners(notice, country), spend: (n) => this.budget.spend("agents", n), save },
      row.profile,
      found.item,
      run
    ).catch((e) => {
      console.error(e);
      run.state = "failed";
      run.error = "The review could not be finished. Try again in a moment.";
      save(run);
    });
    this.ctx.waitUntil(work.then(() => this.budget.save()));
    return run;
  }

  async outline(id: string, notice: number): Promise<Run | Fail> {
    const row = this.loadProfile(id);
    const found = await this.notice(notice);
    const run = this.loadRun(id, notice);
    if (!row || !found || !run || run.state !== "done") return fail(404, "Run the review first.");
    if (run.outline?.length) return run;
    if (!this.budget.allows("agents")) return fail(503, "All of today's reviews are taken. New ones open at {reset}. You can still start the bid and work through its documents now.");
    const res = await outline(this.env.AI, row.profile, found.item, run);
    this.budget.spend("agents", res.neurons);
    this.budget.save();
    if (!res.outline.length) return fail(502, "The outline could not be written. Try again in a moment.");
    const next: Run = { ...run, outline: res.outline, neurons: run.neurons + res.neurons };
    this.store.run("INSERT OR REPLACE INTO run(profile, notice, at, body) VALUES(?, ?, ?, ?)", id, notice, Date.now(), JSON.stringify(next));
    return next;
  }

  async bidCards(id: string): Promise<{ profile: Profile; bids: BidCard[] } | null> {
    const row = this.loadProfile(id);
    return row ? { profile: row.profile, bids: this.bids.cards(id) } : null;
  }

  async openBid(id: string, notice: number, ip: string): Promise<Bid | Fail> {
    const row = this.loadProfile(id);
    const found = await this.notice(notice);
    if (!row || !found) return fail(404, "Notice not found.");
    if (!this.limiter.allow(`o:${ip}`, 30, 3600000)) return fail(429, "Too many new bids from this address. Try again in an hour.");
    return this.bids.open(row.profile, found.item, notice);
  }

  async bid(id: string): Promise<Bid | null> {
    return this.bids.view(id);
  }

  async bidNotice(id: string): Promise<string | null> {
    const bid = this.bids.load(id);
    return bid ? ((await this.notice(bid.notice))?.item.docs ?? null) : null;
  }

  async addDoc(id: string, name: string, pages: [number, string][]): Promise<Bid | Fail> {
    const res = this.bids.addDoc(id, name, pages);
    return typeof res === "string" ? fail(422, res) : res;
  }

  async dropDoc(id: string, name: string): Promise<Bid | null> {
    return this.bids.dropDoc(id, name);
  }

  async readBid(id: string, ip: string): Promise<Bid | Fail> {
    if (!this.limiter.allow(`w:${ip}`, 20, 3600000)) return fail(429, "Too many readings from this address. Try again in an hour.");
    const res = this.bids.start(id);
    if (typeof res === "string") return fail(422, res);
    if (res.work) this.ctx.waitUntil(res.work);
    return res.bid;
  }

  async addNeed(id: string, input: Partial<Need>): Promise<Bid | Fail> {
    const res = this.bids.addNeed(id, input);
    return typeof res === "string" ? fail(422, res) : res;
  }

  async dropNeed(id: string, need: number): Promise<Bid | null> {
    return this.bids.dropNeed(id, need);
  }

  async writeAnswer(id: string, need: number, ip: string): Promise<Bid | Fail> {
    const bid = this.bids.load(id);
    const row = bid && this.loadProfile(bid.profile);
    if (!row) return fail(404, "That bid is not here.");
    if (!this.limiter.allow(`d:${ip}`, 120, 3600000)) return fail(429, "Too many drafts from this address. Try again in an hour.");
    const res = await this.bids.write(row.profile, id, need);
    return typeof res === "string" ? fail(404, res) : { ...res, later: !this.budget.allows("bids") };
  }

  async setAnswer(id: string, need: number, input: { edited?: string | null; done?: boolean }): Promise<Bid | null> {
    return this.bids.setAnswer(id, need, input);
  }

  async removeBid(id: string): Promise<boolean> {
    return this.bids.remove(id);
  }

  async proofs(id: string): Promise<{ proofs: Proof[] } | null> {
    return this.loadProfile(id) ? { proofs: this.bids.proofs(id) } : null;
  }

  async addProof(id: string, name: string, text: string): Promise<{ proofs: Proof[] } | Fail> {
    const row = this.loadProfile(id);
    if (!row) return fail(404, "That company is not here.");
    const res = await this.bids.addProof(row.profile, name, text);
    return typeof res === "string" ? fail(422, res) : { proofs: res };
  }

  async dropProof(id: string, title: string): Promise<{ proofs: Proof[] } | null> {
    return this.loadProfile(id) ? { proofs: this.bids.dropProof(id, title) } : null;
  }

  async matchText(text: string, input: SearchInput): Promise<{ total: number; items: Item[] }> {
    const filter = buildFilter(input);
    const vector = await this.queryVector(text);
    const picks = retrieve(this.live, vector, filter, 24, 24);
    const scores = await this.desk.quick({ summary: text, offers: [], not: [] }, picks.map((c) => c.id));
    const kept = picks.filter((c) => (scores.get(c.id) ?? 0) >= 1.5).sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0)).slice(0, input.limit ?? 20);
    const items = this.items(kept.map((c) => ({ pos: c.pos, score: 0 })));
    items.forEach((it) => (it.fit = Math.round((scores.get(it.id) ?? 0) * 100) / 100));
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
    if (!this.budget.allows("briefs")) return fail(503, "A summary can be written from {reset}. The words of the notice are below.");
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
    const perCountry = new Map<string, number>();
    for (let p = 0; p < l.n; p++) {
      if (!l.alive(p, day)) continue;
      open++;
      if (l.flags[p] & FLAG_TITLED) titled++;
      const code = countryCode(l.country[p]);
      perCountry.set(code, (perCountry.get(code) ?? 0) + 1);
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
      byRegion: Object.fromEntries(Object.entries(REGIONS).map(([r, list]) => [r, list.reduce((n, c) => n + (perCountry.get(c) ?? 0), 0)])),
      countries: [...perCountry.keys()].filter((c) => c !== "ZZ").length,
      jobs: {
        live: job(this.jobs.live),
        awards: job(this.jobs.awards),
        fts: feed(this.jobs.fts),
        cf: feed(this.jobs.cf),
        grants: { start: this.jobs.grants.start, ...meta(this.jobs.grants) },
        ...Object.fromEntries(Object.entries(this.jobs.open).map(([k, v]) => [k, { paging: !!v.cursor, ...meta(v) }])),
        restat: this.jobs.restat ?? null,
        paused: !!this.jobs.paused
      },
      usage: this.budget.snapshot(),
      alarm: await this.ctx.storage.getAlarm()
    };
  }

  async restart(): Promise<void> {
    this.budget.save();
    await this.ctx.storage.setAlarm(Date.now() + 3000);
    this.ctx.abort("restart");
  }

  async control(cmd: string, arg?: { model?: string; titles?: string[]; extra?: Record<string, unknown> }): Promise<unknown> {
    if (cmd === "pause" || cmd === "resume") this.jobs.paused = cmd === "pause";
    else if (cmd === "rescan") this.jobs.live = { ...newWindow(dayOf("2021-01-01"), today()), added: this.jobs.live.added };
    else if (cmd === "refeed") {
      this.jobs.cf = newFeed(150);
      this.jobs.open = {};
    } else if (cmd === "restat") this.jobs.restat = 0;
    else if (cmd === "titles") {
      const res = await translateTitles(this.env.AI, arg?.titles ?? [], arg?.model, arg?.extra);
      this.budget.spend("translate", res.neurons);
      return { neurons: res.neurons, out: res.out, raw: res.raw };
    } else if (cmd !== "kick") return { error: "unknown command" };
    this.store.set("jobs", this.jobs);
    if (cmd !== "pause") await this.ctx.storage.setAlarm(Date.now() + 500);
    return this.status();
  }

  async lab(model: string, input: unknown, neurons: number): Promise<unknown> {
    if (!this.budget.allows("lab") && (this.budget.allows("bids") || this.budget.total() > LIMITS.neurons + 450)) return { error: "lab is closed for today" };
    this.budget.spend("lab", neurons);
    this.budget.save();
    return await this.env.AI.run(model as never, input as never);
  }

  async candidates(queries: string[], perQuery: number, input: SearchInput): Promise<{ id: number; sims: number[]; item: Notice }[]> {
    const filter = buildFilter(input);
    const { vectors, neurons } = await embed(this.env.AI, queries.map(queryText));
    this.budget.spend("lab", neurons);
    const sims = new Map<number, number[]>();
    vectors.forEach((v, q) => {
      for (const h of this.live.search(v, filter, perQuery)) {
        const row = sims.get(h.pos) ?? queries.map(() => 0);
        row[q] = Math.round(h.score * 1000) / 1000;
        sims.set(h.pos, row);
      }
    });
    const bodies = this.store.notices([...sims.keys()].map((p) => this.live.id[p]));
    return [...sims].flatMap(([pos, row]) => {
      const id = this.live.id[pos];
      const item = bodies.get(id);
      return item ? [{ id, sims: row, item }] : [];
    });
  }

  async segment(kind: number, seg: number): Promise<Uint8Array | null> {
    const index = kind === SEG_LIVE ? this.live : this.awards;
    const data = index.pack(seg);
    return data.length ? data : null;
  }
}
