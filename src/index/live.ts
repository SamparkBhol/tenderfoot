import { DIM, SCALE } from "./quant";

export const LIVE_REC = 32 + DIM;
export const LIVE_SEG = 1024;
export const STALE = 400;
export const FLAG_SME = 1;
export const FLAG_DEAD = 2;
export const FLAG_TITLED = 4;

export interface LiveRec {
  id: number;
  uid: number;
  deadline: number;
  published: number;
  value: number;
  cpv: number;
  country: number;
  kind: number;
  source: number;
  flags: number;
  bids: number;
  smeRate: number;
  nSim: number;
  vec: Int8Array;
}

export interface LiveFilter {
  from: number;
  until?: number;
  since?: number;
  kind?: number;
  sources?: Uint8Array;
  countries?: Uint8Array;
  divisions?: Uint8Array;
  minValue?: number;
  maxValue?: number;
  sme?: boolean;
  afterId?: number;
}

export interface Hit {
  pos: number;
  score: number;
}

export class LiveIndex {
  n = 0;
  private cap = 0;
  id = new Uint32Array(0);
  uid = new Float64Array(0);
  deadline = new Uint16Array(0);
  published = new Uint16Array(0);
  value = new Float32Array(0);
  cpv = new Uint32Array(0);
  country = new Uint8Array(0);
  kind = new Uint8Array(0);
  source = new Uint8Array(0);
  flags = new Uint8Array(0);
  bids = new Uint8Array(0);
  smeRate = new Uint8Array(0);
  nSim = new Uint8Array(0);
  vec = new Int8Array(0);
  byId = new Map<number, number>();
  byUid = new Map<number, number>();
  dirty = new Set<number>();
  maxId = 0;

  private grow(need: number) {
    if (need <= this.cap) return;
    const cap = Math.max(need, this.cap * 2, LIVE_SEG);
    const g = <T extends { set(a: T): void }>(old: T, next: T): T => {
      next.set(old);
      return next;
    };
    this.id = g(this.id, new Uint32Array(cap));
    this.uid = g(this.uid, new Float64Array(cap));
    this.deadline = g(this.deadline, new Uint16Array(cap));
    this.published = g(this.published, new Uint16Array(cap));
    this.value = g(this.value, new Float32Array(cap));
    this.cpv = g(this.cpv, new Uint32Array(cap));
    this.country = g(this.country, new Uint8Array(cap));
    this.kind = g(this.kind, new Uint8Array(cap));
    this.source = g(this.source, new Uint8Array(cap));
    this.flags = g(this.flags, new Uint8Array(cap));
    this.bids = g(this.bids, new Uint8Array(cap));
    this.smeRate = g(this.smeRate, new Uint8Array(cap));
    this.nSim = g(this.nSim, new Uint8Array(cap));
    this.vec = g(this.vec, new Int8Array(cap * DIM));
    this.cap = cap;
  }

  private put(rec: LiveRec, track: boolean): number {
    this.grow(this.n + 1);
    const p = this.n++;
    this.id[p] = rec.id;
    this.uid[p] = rec.uid;
    this.deadline[p] = rec.deadline;
    this.published[p] = rec.published;
    this.value[p] = rec.value;
    this.cpv[p] = rec.cpv;
    this.country[p] = rec.country;
    this.kind[p] = rec.kind;
    this.source[p] = rec.source;
    this.flags[p] = rec.flags;
    this.bids[p] = rec.bids;
    this.smeRate[p] = rec.smeRate;
    this.nSim[p] = rec.nSim;
    this.vec.set(rec.vec, p * DIM);
    this.byId.set(rec.id, p);
    if (!(rec.flags & FLAG_DEAD)) this.byUid.set(rec.uid, p);
    if (rec.id > this.maxId) this.maxId = rec.id;
    if (track) this.dirty.add(Math.floor(p / LIVE_SEG));
    return p;
  }

  append(rec: LiveRec): number {
    return this.put(rec, true);
  }

  kill(pos: number) {
    if (this.flags[pos] & FLAG_DEAD) return;
    this.flags[pos] |= FLAG_DEAD;
    if (this.byUid.get(this.uid[pos]) === pos) this.byUid.delete(this.uid[pos]);
    this.touch(pos);
  }

  touch(pos: number) {
    this.dirty.add(Math.floor(pos / LIVE_SEG));
  }

  alive(pos: number, day: number): boolean {
    if (this.flags[pos] & FLAG_DEAD) return false;
    const d = this.deadline[pos];
    return d === 0 ? this.published[pos] >= day - STALE : d >= day;
  }

  vector(pos: number): Int8Array {
    return this.vec.subarray(pos * DIM, pos * DIM + DIM);
  }

  pack(seg: number): Uint8Array {
    const start = seg * LIVE_SEG;
    const count = Math.max(0, Math.min(this.n, start + LIVE_SEG) - start);
    const out = new Uint8Array(count * LIVE_REC);
    const view = new DataView(out.buffer);
    for (let i = 0; i < count; i++) {
      const p = start + i;
      const o = i * LIVE_REC;
      view.setUint32(o, this.id[p], true);
      view.setFloat64(o + 4, this.uid[p], true);
      view.setUint16(o + 12, this.deadline[p], true);
      view.setUint16(o + 14, this.published[p], true);
      view.setFloat32(o + 16, this.value[p], true);
      view.setUint32(o + 20, this.cpv[p], true);
      out[o + 24] = this.country[p];
      out[o + 25] = this.kind[p];
      out[o + 26] = this.source[p];
      out[o + 27] = this.flags[p];
      out[o + 28] = this.bids[p];
      out[o + 29] = this.smeRate[p];
      out[o + 30] = this.nSim[p];
      out.set(new Uint8Array(this.vec.buffer, this.vec.byteOffset + p * DIM, DIM), o + 32);
    }
    return out;
  }

  unpack(data: ArrayBuffer) {
    const bytes = new Uint8Array(data);
    const view = new DataView(data);
    const count = Math.floor(bytes.length / LIVE_REC);
    for (let i = 0; i < count; i++) {
      const o = i * LIVE_REC;
      this.put(
        {
          id: view.getUint32(o, true),
          uid: view.getFloat64(o + 4, true),
          deadline: view.getUint16(o + 12, true),
          published: view.getUint16(o + 14, true),
          value: view.getFloat32(o + 16, true),
          cpv: view.getUint32(o + 20, true),
          country: bytes[o + 24],
          kind: bytes[o + 25],
          source: bytes[o + 26],
          flags: bytes[o + 27],
          bids: bytes[o + 28],
          smeRate: bytes[o + 29],
          nSim: bytes[o + 30],
          vec: new Int8Array(data, o + 32, DIM)
        },
        false
      );
    }
  }

  passes(p: number, f: LiveFilter): boolean {
    if (this.flags[p] & FLAG_DEAD) return false;
    if (f.afterId !== undefined && this.id[p] <= f.afterId) return false;
    const d = this.deadline[p];
    if (d === 0 ? this.published[p] < f.from - STALE : d < f.from) return false;
    if (f.until !== undefined && (d === 0 || d > f.until)) return false;
    if (f.since !== undefined && this.published[p] < f.since) return false;
    if (f.kind !== undefined && this.kind[p] !== f.kind) return false;
    if (f.sources && !f.sources[this.source[p]]) return false;
    if (f.countries && !f.countries[this.country[p]]) return false;
    if (f.divisions && !f.divisions[Math.floor(this.cpv[p] / 1000000)]) return false;
    if (f.sme && !(this.flags[p] & FLAG_SME)) return false;
    const v = this.value[p];
    if (f.minValue !== undefined && (v === 0 || v < f.minValue)) return false;
    if (f.maxValue !== undefined && (v === 0 || v > f.maxValue)) return false;
    return true;
  }

  search(query: Float32Array, f: LiveFilter, k: number): Hit[] {
    const heapScore = new Float32Array(k);
    const heapPos = new Int32Array(k);
    let size = 0;
    const vec = this.vec;
    for (let p = 0; p < this.n; p++) {
      if (!this.passes(p, f)) continue;
      const o = p * DIM;
      let dot = 0;
      for (let j = 0; j < DIM; j++) dot += query[j] * vec[o + j];
      if (size < k) {
        let i = size++;
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (heapScore[parent] <= dot) break;
          heapScore[i] = heapScore[parent];
          heapPos[i] = heapPos[parent];
          i = parent;
        }
        heapScore[i] = dot;
        heapPos[i] = p;
      } else if (dot > heapScore[0]) {
        let i = 0;
        for (;;) {
          let child = 2 * i + 1;
          if (child >= size) break;
          if (child + 1 < size && heapScore[child + 1] < heapScore[child]) child++;
          if (heapScore[child] >= dot) break;
          heapScore[i] = heapScore[child];
          heapPos[i] = heapPos[child];
          i = child;
        }
        heapScore[i] = dot;
        heapPos[i] = p;
      }
    }
    const hits: Hit[] = [];
    for (let i = 0; i < size; i++) hits.push({ pos: heapPos[i], score: heapScore[i] / SCALE });
    return hits.sort((a, b) => b.score - a.score);
  }

  count(f: LiveFilter): number {
    let c = 0;
    for (let p = 0; p < this.n; p++) if (this.passes(p, f)) c++;
    return c;
  }
}
