import { QUICK } from "../ai/judge";
import { docText, embed, queryText } from "../ai/embed";
import { fullNotice } from "../agent/source";
import type { Budget } from "../budget";
import { DIM } from "../index/quant";
import { chunk, clip } from "../lib/util";
import type { Profile } from "../match/profile";
import { newId } from "../match/profile";
import { readSite, safeUrl } from "../match/site";
import type { Notice } from "../model";
import type { Store } from "../store";
import { CHUNK, MAX_CHUNKS, cueScore, cutPage, type Chunk } from "./chunks";
import { ANCHORS, alike, mergeNeeds, readBatch } from "./read";
import { sweep, uncovered } from "./sweep";
import type { Answer, Bid, BidCard, Criterion, Need, NeedKind, Proof, Source } from "./types";
import { draft, mark } from "./write";

export const MAX_DOCS = 24;
const SIEVE = 110;
const CLOSE = 54;
const SMALL = 36;
const PER_BATCH = 7;
const STALL = 90000;
const RETRY = 45 * 60000;
const MAX_PROOF = 260;
const NOTICE_DOC = "Official notice";
const KINDS: NeedKind[] = ["answer", "proof", "form", "rule"];

const SIFT = {
  use: {
    type: "score",
    instructions: "Someone is preparing a bid. Judge whether this passage from the tender documents tells them something to do for the bid.",
    criteria: [
      "No. Background, definitions, contents, or duties that only start after the contract is signed",
      "Partly. It gives useful context for the bid but asks for nothing",
      "Yes. It asks the bidder to write, prove, fill in or follow something, or says how bids are scored"
    ]
  }
};

const dot = (a: Float32Array, ao: number, b: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < DIM; i++) s += a[ao + i] * b[i];
  return s;
};

function join(vectors: Float32Array[]): Uint8Array {
  const all = new Float32Array(vectors.length * DIM);
  vectors.forEach((v, i) => all.set(v, i * DIM));
  return new Uint8Array(all.buffer);
}

const floats = (b: ArrayBuffer) => new Float32Array(b.slice(0));
const sameNeed = (a: Omit<Need, "id">, b: Omit<Need, "id">) => a.kind === b.kind && (a.quote === b.quote || (alike(a.need, b.need) >= 0.8 && alike(b.need, a.need) >= 0.6));

export class BidDesk {
  private anchors: Float32Array[] | null = null;
  private active = new Set<string>();

  constructor(private ai: Ai, private store: Store, private budget: Budget) {}

  load(id: string): Bid | null {
    if (!/^[a-z0-9]{16,32}$/.test(id)) return null;
    const row = this.store.run<{ body: string }>("SELECT body FROM bid WHERE id = ?", id)[0];
    return row ? (JSON.parse(row.body) as Bid) : null;
  }

  view(id: string): Bid | null {
    const bid = this.load(id);
    if (!bid) return null;
    return { ...bid, later: !this.budget.allows("bids") };
  }

  private put(bid: Bid) {
    this.store.run("INSERT OR REPLACE INTO bid(id, profile, notice, at, body) VALUES(?, ?, ?, ?, ?)", bid.id, bid.profile, bid.notice, Date.now(), JSON.stringify(bid));
  }

  private patch(id: string, change: (bid: Bid) => void): Bid | null {
    const bid = this.load(id);
    if (!bid) return null;
    change(bid);
    this.put(bid);
    return bid;
  }

  private step(id: string, text: string) {
    this.patch(id, (b) => {
      b.steps = [...b.steps, { at: Date.now(), text }].slice(-14);
    });
  }

  cards(profile: string): BidCard[] {
    return this.store.run<{ body: string }>("SELECT body FROM bid WHERE profile = ? ORDER BY at DESC LIMIT 40", profile).map((r) => {
      const b = JSON.parse(r.body) as Bid;
      return { id: b.id, notice: b.notice, title: b.title, buyer: b.buyer, deadline: b.deadline, needs: b.needs.length, ready: b.needs.filter((n) => b.answers[n.id]?.done).length };
    });
  }

  async open(profile: Profile, notice: Notice, noticeId: number): Promise<Bid> {
    const old = this.store.run<{ id: string }>("SELECT id FROM bid WHERE profile = ? AND notice = ?", profile.id, noticeId)[0];
    if (old) return this.view(old.id)!;
    const bid: Bid = {
      id: newId(),
      profile: profile.id,
      notice: noticeId,
      title: notice.titleEn ?? notice.title,
      buyer: notice.buyer,
      country: notice.country,
      deadline: notice.deadline,
      docs: [],
      state: "collecting",
      steps: [],
      needs: [],
      criteria: [],
      answers: {},
      loose: [],
      parts: 0,
      close: 0,
      created: Date.now()
    };
    this.put(bid);
    const full = await fullNotice(notice).catch(() => null);
    const text = (full?.passages ?? [{ head: notice.title, text: notice.summary }]).map((p) => `${p.head}: ${p.text}`).join("\n");
    this.addDoc(bid.id, NOTICE_DOC, [[1, text]]);
    return this.view(bid.id)!;
  }

  addDoc(id: string, name: string, pages: [number, string][]): Bid | string {
    const bid = this.load(id);
    if (!bid) return "That bid is not here.";
    const title = clip(name, 120) || "Document";
    const others = bid.docs.filter((d) => d.name !== title);
    if (others.length >= MAX_DOCS) return `A bid can hold ${MAX_DOCS} documents.`;
    const parts = pages.flatMap(([page, text]) => cutPage(title, page, text));
    if (!parts.length) return "No text could be read from that file. If it is a scan, run it through text recognition first.";
    const room = MAX_CHUNKS - others.reduce((n, d) => n + d.parts, 0);
    if (room < 1) return "This bid already holds as much text as it can read. Remove a document first.";
    const kept = parts.length <= room ? parts : parts.map((p, i) => ({ p, i, s: cueScore(p.text) })).sort((a, b) => b.s - a.s).slice(0, room).sort((a, b) => a.i - b.i).map((x) => x.p);
    const body = JSON.stringify(kept.map((c) => [c.page, c.text]));
    if (body.length * 1.6 > 1_900_000) return "That document is too long. Split it and add the parts.";
    this.store.run("INSERT OR REPLACE INTO pack(bid, doc, body, vec) VALUES(?, ?, ?, NULL)", id, title, body);
    return this.patch(id, (b) => {
      b.docs = [...b.docs.filter((d) => d.name !== title), { name: title, pages: pages.length, parts: kept.length }];
      if (b.state === "ready") b.state = "collecting";
    })!;
  }

  dropDoc(id: string, name: string): Bid | null {
    this.store.run("DELETE FROM pack WHERE bid = ? AND doc = ?", id, name);
    return this.patch(id, (b) => {
      b.docs = b.docs.filter((d) => d.name !== name);
      b.needs = b.needs.filter((n) => n.doc !== name || n.own || b.answers[n.id]?.edited);
      b.criteria = b.criteria.filter((c) => c.doc !== name);
      b.loose = b.loose.filter((l) => l.doc !== name);
    });
  }

  remove(id: string): boolean {
    if (!this.load(id)) return false;
    this.store.run("DELETE FROM pack WHERE bid = ?", id);
    this.store.run("DELETE FROM bid WHERE id = ?", id);
    return true;
  }

  private chunks(id: string): { doc: string; list: Chunk[]; vec: Float32Array | null }[] {
    return this.store
      .run<{ doc: string; body: string; vec: ArrayBuffer | null }>("SELECT doc, body, vec FROM pack WHERE bid = ?", id)
      .map((r) => ({ doc: r.doc, list: (JSON.parse(r.body) as [number, string][]).map(([page, text]) => ({ doc: r.doc, page, text })), vec: r.vec ? floats(r.vec) : null }));
  }

  private adopt(bid: Bid, fresh: Omit<Need, "id">[]) {
    const next: Need[] = [];
    let top = bid.needs.reduce((m, n) => Math.max(m, n.id), 0);
    for (const n of fresh) {
      const old = bid.needs.find((o) => !next.some((x) => x.id === o.id) && sameNeed(o, n));
      next.push({ ...n, id: old?.id ?? ++top, own: old?.own });
    }
    for (const o of bid.needs) if (!next.some((n) => n.id === o.id) && (o.own || bid.answers[o.id]?.edited || bid.answers[o.id]?.done)) next.push(o);
    bid.needs = next;
  }

  private quickly(id: string, all: Chunk[]) {
    const strict = sweep(all);
    const found = strict.length >= 8 ? strict : sweep(all, true);
    const needs = mergeNeeds(found.slice(0, 160).map((l) => ({ kind: l.kind, need: l.text, quote: clip(l.text, 320), doc: l.doc, page: l.page })));
    this.patch(id, (b) => {
      this.adopt(b, needs);
      b.loose = [];
      b.parts = all.length;
      b.close = 0;
      b.quick = true;
      b.state = "ready";
      b.steps = [];
    });
  }

  start(id: string): { bid: Bid; work: Promise<void> | null } | string {
    const bid = this.load(id);
    if (!bid) return "That bid is not here.";
    if (bid.state === "reading" && this.active.has(id) && Date.now() - (bid.steps.at(-1)?.at ?? 0) < STALL) return { bid, work: null };
    if (!bid.docs.length) return "Add a document first.";
    const all = this.chunks(id).flatMap((p) => p.list);
    if (!this.budget.allows("bids")) {
      this.quickly(id, all);
      return { bid: this.view(id)!, work: null };
    }
    const next = this.patch(id, (b) => {
      b.state = "reading";
      b.started = Date.now();
      b.steps = [{ at: Date.now(), text: `Opening ${b.docs.length} ${b.docs.length === 1 ? "document" : "documents"}, ${all.length} passages` }];
      b.error = undefined;
    })!;
    this.active.add(id);
    const work = this.read(id)
      .catch((e) => {
        console.error(e);
        this.quickly(id, all);
      })
      .finally(() => {
        this.active.delete(id);
        this.budget.save();
      });
    return { bid: next, work };
  }

  async resume(): Promise<boolean> {
    if (!this.budget.allows("bids")) return false;
    for (const r of this.store.run<{ body: string }>("SELECT body FROM bid WHERE at > ? ORDER BY at DESC LIMIT 60", Date.now() - 30 * 86400000)) {
      const b = JSON.parse(r.body) as Bid;
      const stuck = b.state === "reading" && !this.active.has(b.id);
      if ((!b.quick && !stuck) || (b.tries ?? 0) >= 3 || (b.tries && Date.now() - (b.started ?? 0) < RETRY)) continue;
      this.patch(b.id, (x) => {
        x.tries = (x.tries ?? 0) + 1;
      });
      const run = this.start(b.id);
      if (typeof run === "string" || !run.work) continue;
      await run.work;
      return true;
    }
    return false;
  }

  private async vectors(id: string): Promise<{ list: Chunk; vec: Float32Array; at: number }[]> {
    const out: { list: Chunk; vec: Float32Array; at: number }[] = [];
    for (const p of this.chunks(id)) {
      let vec = p.vec;
      if (!vec || vec.length !== p.list.length * DIM) {
        const res = await embed(this.ai, p.list.map((c) => docText(c.doc, c.text)));
        this.budget.spend("bids", res.neurons);
        const bytes = join(res.vectors);
        this.store.run("UPDATE pack SET vec = ? WHERE bid = ? AND doc = ?", bytes, id, p.doc);
        vec = new Float32Array(bytes.buffer as ArrayBuffer);
      }
      const v = vec;
      p.list.forEach((c, i) => out.push({ list: c, vec: v, at: i * DIM }));
    }
    return out;
  }

  private async sift(c: Chunk): Promise<number> {
    const res = (await this.ai.run(QUICK as never, { model: QUICK.split("/").pop(), state: { passage: clip(c.text, CHUNK) }, questions: SIFT } as never)) as {
      answers?: { use?: { score?: number } };
      usage?: { input_tokens?: number };
    };
    this.budget.spend("bids", ((res.usage?.input_tokens ?? 420) * 3455) / 1e6);
    return res.answers?.use?.score ?? 0;
  }

  private async read(id: string): Promise<void> {
    const bid = this.load(id)!;
    const rows = await this.vectors(id);
    if (!this.anchors) {
      const res = await embed(this.ai, ANCHORS.map(queryText));
      this.budget.spend("bids", res.neurons);
      this.anchors = res.vectors;
    }
    const anchors = this.anchors;
    const ranked = rows
      .map((r, i) => ({ i, c: r.list, s: Math.max(...anchors.map((a) => dot(r.vec, r.at, a))) + cueScore(r.list.text) }))
      .sort((a, b) => b.s - a.s);
    let picks = ranked.slice(0, rows.length <= SMALL ? SMALL : SIEVE);
    if (rows.length > SMALL) {
      this.step(id, `Sorting out the ${picks.length} passages most likely to ask for something`);
      const scored: { i: number; c: Chunk; s: number }[] = [];
      for (const wave of chunk(picks, 16)) {
        const marks = await Promise.all(wave.map((p) => this.sift(p.c).catch(() => 1)));
        wave.forEach((p, k) => scored.push({ ...p, s: marks[k] + p.s * 0.2 }));
      }
      picks = scored.filter((p) => p.s >= 0.9).sort((a, b) => b.s - a.s).slice(0, CLOSE);
    }
    picks.sort((a, b) => a.i - b.i);
    const batches = chunk(picks.map((p) => p.c), PER_BATCH);
    const needs: Omit<Need, "id">[] = [];
    const criteria: Criterion[] = [];
    let missed = 0;
    for (const wave of chunk(batches, 3)) {
      const first = wave[0][0];
      const last = wave.at(-1)!.at(-1)!;
      this.step(id, first.doc === last.doc ? `Reading ${first.doc}, ${first.page === last.page ? `page ${first.page}` : `pages ${first.page} to ${last.page}`}` : `Reading ${first.doc} and ${last.doc}`);
      const done = await Promise.all(wave.map((b) => readBatch(this.ai, bid.title, b).catch(() => readBatch(this.ai, bid.title, b).catch(() => null))));
      for (const d of done) {
        if (!d) {
          missed++;
          continue;
        }
        this.budget.spend("bids", d.neurons);
        needs.push(...d.needs);
        criteria.push(...d.criteria);
      }
      this.patch(id, (b) => {
        this.adopt(b, mergeNeeds(needs));
        b.criteria = criteria;
      });
    }
    if (batches.length && missed === batches.length) throw new Error("no batch could be read");
    this.step(id, "Checking that no demand was left out");
    const merged = mergeNeeds(needs);
    const loose = uncovered(sweep(rows.map((r) => r.list)), [...merged, ...criteria.map((c) => ({ quote: c.quote, need: c.name }))]);
    this.patch(id, (b) => {
      this.adopt(b, merged);
      b.criteria = criteria.filter((c, i) => criteria.findIndex((x) => x.quote === c.quote || alike(x.name, c.name) >= 0.9) === i).slice(0, 30);
      b.loose = loose.slice(0, 120);
      b.parts = rows.length;
      b.close = picks.length;
      b.quick = missed > 0 ? true : undefined;
      if (!missed) b.tries = undefined;
      b.state = "ready";
      b.steps = [];
    });
  }

  addNeed(id: string, input: Partial<Need>): Bid | string {
    const text = clip(input.need ?? "", 400);
    if (text.length < 6) return "Write what the buyer asks for.";
    const bid = this.patch(id, (b) => {
      const top = b.needs.reduce((m, n) => Math.max(m, n.id), 0);
      b.needs.push({
        id: top + 1,
        kind: KINDS.includes(input.kind as NeedKind) ? (input.kind as NeedKind) : "answer",
        need: text,
        quote: clip(input.quote ?? "", 420),
        doc: clip(input.doc ?? "", 120),
        page: Number(input.page) || 0,
        own: true
      });
      b.loose = b.loose.filter((l) => l.text !== input.quote);
    });
    return bid ?? "That bid is not here.";
  }

  dropNeed(id: string, need: number): Bid | null {
    return this.patch(id, (b) => {
      b.needs = b.needs.filter((n) => n.id !== need);
      delete b.answers[need];
    });
  }

  async seedProof(profile: Profile): Promise<void> {
    if (this.store.run<{ c: number }>("SELECT COUNT(*) AS c FROM proof WHERE profile = ? AND kind = 'site'", profile.id)[0]?.c) return;
    const parts = [`${profile.summary} ${profile.offers.length ? `We offer ${profile.offers.map((o) => o.what).join("; ")}.` : ""}`];
    const target = profile.url ? safeUrl(profile.url) : null;
    const site = target ? await readSite(target).catch(() => null) : null;
    if (site) parts.push(...cutPage("site", 1, `${site.description}\n${site.text}`).map((c) => c.text));
    await this.insertProof(profile.id, site ? "Your website" : "Your description", "site", parts);
  }

  private async insertProof(profile: string, title: string, kind: Proof["from"], parts: string[]): Promise<void> {
    const res = this.budget.allows("queries") ? await embed(this.ai, parts.map((p) => docText(title, p))).catch(() => null) : null;
    if (res) this.budget.spend("bids", res.neurons);
    parts.forEach((text, i) =>
      this.store.run("INSERT INTO proof(profile, title, kind, text, vec) VALUES(?, ?, ?, ?, ?)", profile, title, kind, text, res ? join([res.vectors[i]]) : null)
    );
  }

  async addProof(profile: Profile, name: string, text: string): Promise<Proof[] | string> {
    const title = clip(name, 120) || "Your note";
    const count = this.store.run<{ c: number }>("SELECT COUNT(*) AS c FROM proof WHERE profile = ?", profile.id)[0]?.c ?? 0;
    const parts = text.trim().length < 25 ? (text.trim().length > 1 ? [text.trim()] : []) : cutPage(title, 1, text).map((c) => c.text);
    if (!parts.length) return "There is no text to keep.";
    if (count + parts.length > MAX_PROOF) return "Your proof library is full. Remove something first.";
    await this.insertProof(profile.id, title, "own", parts);
    this.budget.save();
    return this.proofs(profile.id);
  }

  proofs(profile: string): Proof[] {
    return this.store.run<Proof>("SELECT title, COUNT(*) AS parts, kind AS 'from' FROM proof WHERE profile = ? GROUP BY title, kind ORDER BY MIN(id)", profile);
  }

  dropProof(profile: string, title: string): Proof[] {
    this.store.run("DELETE FROM proof WHERE profile = ? AND title = ?", profile, title);
    return this.proofs(profile);
  }

  private async sources(profile: Profile, need: Need): Promise<Source[]> {
    const rows = this.store.run<{ title: string; kind: string; text: string; vec: ArrayBuffer | null }>("SELECT title, kind, text, vec FROM proof WHERE profile = ?", profile.id);
    const ask = `${need.need} ${need.quote}`;
    const vec = this.budget.allows("queries") ? await embed(this.ai, [queryText(ask)]).catch(() => null) : null;
    if (vec) this.budget.spend("bids", vec.neurons);
    const facts = Object.entries(profile.facts).filter(([, v]) => v);
    const picks = rows
      .map((r) => ({ r, s: (vec && r.vec ? dot(floats(r.vec), 0, vec.vectors[0]) : alike(r.text, ask) * 0.6) + (r.kind === "own" ? 0.04 : 0) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 5);
    const list = picks.map((p) => ({ title: p.r.title, text: p.r.text }));
    if (facts.length) list.unshift({ title: "Facts you confirmed", text: facts.map(([k, v]) => `${k}: ${v}`).join(". ") });
    return list.map((s, i) => ({ id: i + 1, ...s }));
  }

  async write(profile: Profile, id: string, needId: number): Promise<Bid | string> {
    const bid = this.load(id);
    const need = bid?.needs.find((n) => n.id === needId);
    if (!bid || !need) return "That requirement is not here.";
    await this.seedProof(profile);
    const sources = await this.sources(profile, need);
    const answer: Answer = { sentences: [], sources, at: Date.now() };
    if (this.budget.allows("bids")) {
      const context = `${profile.name} ${bid.title} ${bid.buyer} ${need.doc}`;
      const res = await draft(this.ai, need, sources, context, profile.name).catch(() => null);
      if (res) {
        this.budget.spend("bids", res.neurons);
        answer.sentences = res.sentences;
        const text = res.sentences.filter((s) => s.state === "proven" || s.state === "plain").map((s) => s.text).join(" ");
        const m = text ? await mark(this.ai, need, text).catch(() => null) : null;
        if (m) {
          answer.score = m.score;
          this.budget.spend("bids", m.neurons);
        } else if (!text) answer.score = 0;
      }
      this.budget.save();
    }
    return this.patch(id, (b) => {
      const old = b.answers[needId];
      b.answers[needId] = { ...answer, sentences: answer.sentences.length ? answer.sentences : (old?.sentences ?? []), edited: answer.sentences.length ? undefined : old?.edited, done: undefined };
    })!;
  }

  setAnswer(id: string, need: number, input: { edited?: string | null; done?: boolean }): Bid | null {
    return this.patch(id, (b) => {
      if (!b.needs.some((n) => n.id === need)) return;
      const a = b.answers[need] ?? { sentences: [], sources: [], at: Date.now() };
      if (input.edited !== undefined) a.edited = input.edited === null ? undefined : input.edited.slice(0, 12000);
      if (input.done !== undefined) a.done = input.done || undefined;
      a.at = Date.now();
      b.answers[need] = a;
    });
  }
}
