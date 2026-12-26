import { toCode } from "./index/quant";
import { NEAR_DIST, NEAR_K, flushLive, type Deps } from "./ingest/jobs";
import { today } from "./lib/util";

const RESTAT_CHUNK = 250;

export function restatChunk(d: Deps, cursor: number): number {
  const end = Math.min(d.live.n, cursor + RESTAT_CHUNK);
  const day = today();
  for (let p = cursor; p < end; p++) {
    if (!d.live.alive(p, day)) continue;
    const s = d.awards.stats(toCode(d.live.vector(p)), NEAR_K, NEAR_DIST);
    d.live.bids[p] = Math.min(255, s.bids);
    d.live.smeRate[p] = s.smeRate;
    d.live.nSim[p] = Math.min(255, s.count);
    d.live.touch(p);
  }
  flushLive(d);
  return end;
}
