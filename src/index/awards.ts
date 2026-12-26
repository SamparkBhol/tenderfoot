import { WORDS, popcount } from "./quant";

export const AWARD_REC = 40 + WORDS * 4;
export const AWARD_SEG = 4096;

export interface AwardRec {
  pub: number;
  year: number;
  date: number;
  cpv: number;
  value: number;
  winners: number[];
  buyer: number;
  country: number;
  size: number;
  bids: number;
  source: number;
  code: Uint32Array;
}

export interface AwardStats {
  count: number;
  bids: number;
  smeRate: number;
  value: number;
}

export class AwardIndex {
  n = 0;
  private cap = 0;
  pub = new Uint32Array(0);
  year = new Uint16Array(0);
  date = new Uint16Array(0);
  cpv = new Uint32Array(0);
  value = new Float32Array(0);
  winners = new Uint32Array(0);
  buyer = new Uint32Array(0);
  country = new Uint8Array(0);
  size = new Uint8Array(0);
  bids = new Uint8Array(0);
  source = new Uint8Array(0);
  code = new Uint32Array(0);
  dirty = new Set<number>();
  private dist = new Uint16Array(0);

  private grow(need: number) {
    if (need <= this.cap) return;
    const cap = Math.max(need, this.cap * 2, AWARD_SEG);
    const g = <T extends { set(a: T): void }>(old: T, next: T): T => {
      next.set(old);
      return next;
    };
    this.pub = g(this.pub, new Uint32Array(cap));
    this.year = g(this.year, new Uint16Array(cap));
    this.date = g(this.date, new Uint16Array(cap));
    this.cpv = g(this.cpv, new Uint32Array(cap));
    this.value = g(this.value, new Float32Array(cap));
    this.winners = g(this.winners, new Uint32Array(cap * 3));
    this.buyer = g(this.buyer, new Uint32Array(cap));
    this.country = g(this.country, new Uint8Array(cap));
    this.size = g(this.size, new Uint8Array(cap));
    this.bids = g(this.bids, new Uint8Array(cap));
    this.source = g(this.source, new Uint8Array(cap));
    this.code = g(this.code, new Uint32Array(cap * WORDS));
    this.dist = new Uint16Array(cap);
    this.cap = cap;
  }

  private put(rec: AwardRec, track: boolean) {
    this.grow(this.n + 1);
    const p = this.n++;
    this.pub[p] = rec.pub;
    this.year[p] = rec.year;
    this.date[p] = rec.date;
    this.cpv[p] = rec.cpv;
    this.value[p] = rec.value;
    for (let i = 0; i < 3; i++) this.winners[p * 3 + i] = rec.winners[i] ?? 0;
    this.buyer[p] = rec.buyer;
    this.country[p] = rec.country;
    this.size[p] = rec.size;
    this.bids[p] = rec.bids;
    this.source[p] = rec.source;
    this.code.set(rec.code, p * WORDS);
    if (track) this.dirty.add(Math.floor(p / AWARD_SEG));
  }

  append(rec: AwardRec) {
    this.put(rec, true);
  }

  pack(seg: number): Uint8Array {
    const start = seg * AWARD_SEG;
    const count = Math.max(0, Math.min(this.n, start + AWARD_SEG) - start);
    const out = new Uint8Array(count * AWARD_REC);
    const view = new DataView(out.buffer);
    for (let i = 0; i < count; i++) {
      const p = start + i;
      const o = i * AWARD_REC;
      view.setUint32(o, this.pub[p], true);
      view.setUint16(o + 4, this.year[p], true);
      view.setUint16(o + 6, this.date[p], true);
      view.setUint32(o + 8, this.cpv[p], true);
      view.setFloat32(o + 12, this.value[p], true);
      for (let w = 0; w < 3; w++) view.setUint32(o + 16 + w * 4, this.winners[p * 3 + w], true);
      view.setUint32(o + 28, this.buyer[p], true);
      out[o + 32] = this.country[p];
      out[o + 33] = this.size[p];
      out[o + 34] = this.bids[p];
      out[o + 35] = this.source[p];
      for (let w = 0; w < WORDS; w++) view.setUint32(o + 40 + w * 4, this.code[p * WORDS + w], true);
    }
    return out;
  }

  unpack(data: ArrayBuffer) {
    const bytes = new Uint8Array(data);
    const view = new DataView(data);
    const count = Math.floor(bytes.length / AWARD_REC);
    const code = new Uint32Array(WORDS);
    for (let i = 0; i < count; i++) {
      const o = i * AWARD_REC;
      for (let w = 0; w < WORDS; w++) code[w] = view.getUint32(o + 40 + w * 4, true);
      this.put(
        {
          pub: view.getUint32(o, true),
          year: view.getUint16(o + 4, true),
          date: view.getUint16(o + 6, true),
          cpv: view.getUint32(o + 8, true),
          value: view.getFloat32(o + 12, true),
          winners: [view.getUint32(o + 16, true), view.getUint32(o + 20, true), view.getUint32(o + 24, true)],
          buyer: view.getUint32(o + 28, true),
          country: bytes[o + 32],
          size: bytes[o + 33],
          bids: bytes[o + 34],
          source: bytes[o + 35],
          code
        },
        false
      );
    }
  }

  nearest(query: Uint32Array, k: number, maxDist: number): { pos: number; dist: number }[] {
    const n = this.n;
    const code = this.code;
    const dist = this.dist;
    const hist = new Uint32Array(WORDS * 32 + 1);
    const q0 = query[0], q1 = query[1], q2 = query[2], q3 = query[3];
    const q4 = query[4], q5 = query[5], q6 = query[6], q7 = query[7];
    for (let p = 0, o = 0; p < n; p++, o += WORDS) {
      const d =
        popcount(code[o] ^ q0) + popcount(code[o + 1] ^ q1) + popcount(code[o + 2] ^ q2) + popcount(code[o + 3] ^ q3) +
        popcount(code[o + 4] ^ q4) + popcount(code[o + 5] ^ q5) + popcount(code[o + 6] ^ q6) + popcount(code[o + 7] ^ q7);
      dist[p] = d;
      hist[d]++;
    }
    let cut = 0;
    let seen = 0;
    while (cut <= maxDist && seen + hist[cut] <= k) seen += hist[cut++];
    const out: { pos: number; dist: number }[] = [];
    for (let p = 0; p < n; p++) if (dist[p] < cut) out.push({ pos: p, dist: dist[p] });
    if (cut <= maxDist) for (let p = 0; p < n && out.length < k; p++) if (dist[p] === cut) out.push({ pos: p, dist: cut });
    return out.sort((a, b) => a.dist - b.dist);
  }

  stats(query: Uint32Array, k: number, maxDist: number): AwardStats {
    const near = this.nearest(query, k, maxDist);
    const bids: number[] = [];
    const values: number[] = [];
    let sized = 0;
    let sme = 0;
    for (const { pos } of near) {
      if (this.bids[pos]) bids.push(this.bids[pos]);
      if (this.value[pos] > 0) values.push(this.value[pos]);
      const s = this.size[pos];
      if (s) {
        sized++;
        if (s < 4) sme++;
      }
    }
    bids.sort((a, b) => a - b);
    values.sort((a, b) => a - b);
    return {
      count: near.length,
      bids: bids.length ? bids[bids.length >> 1] : 0,
      smeRate: sized >= 5 ? Math.round((100 * sme) / sized) : 255,
      value: values.length ? values[values.length >> 1] : 0
    };
  }
}
