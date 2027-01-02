import type { LiveFilter, LiveIndex } from "../index/live";
import { DIM } from "../index/quant";

const K = 20;

export interface Candidate {
  pos: number;
  id: number;
  rank: number;
}

export function retrieve(live: LiveIndex, vectors: Float32Array, filter: LiveFilter, limit: number, per = 40): Candidate[] {
  const scores = new Map<number, number>();
  const count = Math.floor(vectors.length / DIM);
  for (let q = 0; q < count; q++) {
    const weight = q === 0 ? 1.5 : 1;
    live.search(vectors.subarray(q * DIM, q * DIM + DIM), filter, per).forEach((h, r) => {
      scores.set(h.pos, (scores.get(h.pos) ?? 0) + weight / (K + r));
    });
  }
  return [...scores]
    .map(([pos, rank]) => ({ pos, id: live.id[pos], rank }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit);
}
