import { FLAG_TITLED } from "./index/live";
import { toCode } from "./index/quant";
import { NEAR_DIST, NEAR_K, flushLive, type Deps } from "./ingest/jobs";
import { today } from "./lib/util";
import { translateTitles } from "./match/brief";

const RESTAT_CHUNK = 250;
const TITLE_BATCH = 16;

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

export async function translateChunk(d: Deps, cursor: { pos: number }): Promise<boolean> {
  if (!d.budget.allows("translate") || d.budget.rowsLeft() < 3000) return false;
  const day = today();
  const picked: number[] = [];
  while (cursor.pos > 0 && picked.length < TITLE_BATCH) {
    const p = --cursor.pos;
    if (d.live.alive(p, day) && !(d.live.flags[p] & FLAG_TITLED)) picked.push(p);
  }
  if (!picked.length) return false;
  const bodies = d.store.notices(picked.map((p) => d.live.id[p]));
  const todo = picked.filter((p) => {
    const b = bodies.get(d.live.id[p]);
    return b && !b.titleEn && b.lang !== "eng" && b.title.length > 3;
  });
  let translated: (string | null)[] = [];
  if (todo.length) {
    const res = await translateTitles(d.ai, todo.map((p) => bodies.get(d.live.id[p])!.title));
    d.budget.spend("translate", res.neurons);
    translated = res.out;
  }
  todo.forEach((p, i) => {
    const body = bodies.get(d.live.id[p])!;
    const t = translated[i];
    if (t && t.toLowerCase() !== body.title.toLowerCase()) d.store.putNotice(d.live.id[p], { ...body, titleEn: t });
  });
  for (const p of picked) {
    d.live.flags[p] |= FLAG_TITLED;
    d.live.touch(p);
  }
  flushLive(d);
  return true;
}
