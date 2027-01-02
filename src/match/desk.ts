import { CAREFUL, QUICK, judge } from "../ai/judge";
import type { Budget } from "../budget";
import type { LiveIndex } from "../index/live";
import { chunk } from "../lib/util";
import type { Notice } from "../model";
import type { Store } from "../store";
import { revision, type Profile } from "./profile";

export const STRONG = 2;
export const POSSIBLE = 1.6;
const PARALLEL = 8;
const WAVE = 20;
const KEEP_GOING = 1.4;
const SECOND = 12;
const SECOND_FLOOR = 0.9;

export interface Fit {
  a: number;
  b: number | null;
}

export interface Progress {
  done: number;
  of: number;
  running: boolean;
  paused: boolean;
}

interface Reading {
  done: number;
  of: number;
}

export const fitScore = (f: Fit): number => (f.b === null ? f.a : (f.a + f.b) / 2);

export class Desk {
  private reading = new Map<string, Reading>();

  constructor(private ai: Ai, private live: LiveIndex, private store: Store, private budget: Budget) {}

  fits(profile: Profile): Map<number, Fit> {
    const rows = this.store.run<{ notice: number; a: number; b: number | null }>(
      "SELECT notice, a, b FROM fit WHERE profile = ? AND rev = ?",
      profile.id,
      revision(profile)
    );
    return new Map(rows.map((r) => [r.notice, { a: r.a, b: r.b }]));
  }

  rejected(profile: string): Map<number, string> {
    const rows = this.store.run<{ notice: number; title: string }>("SELECT notice, title FROM vote WHERE profile = ? ORDER BY at DESC", profile);
    return new Map(rows.map((r) => [r.notice, r.title]));
  }

  progress(id: string, pending: number): Progress {
    const r = this.reading.get(id);
    return { done: r?.done ?? 0, of: r?.of ?? 0, running: !!r, paused: !r && pending > 0 };
  }

  private put(profile: Profile, notice: number, fit: Fit) {
    this.store.run(
      "INSERT OR REPLACE INTO fit(profile, notice, rev, a, b, at) VALUES(?, ?, ?, ?, ?, ?)",
      profile.id,
      notice,
      revision(profile),
      fit.a,
      fit.b,
      Date.now()
    );
  }

  private async pass(profile: Profile, ids: number[], bodies: Map<number, Notice>, model: string, seen: (id: number, score: number) => void) {
    const turned = [...this.rejected(profile.id).values()].slice(0, 5);
    for (const part of chunk(ids, PARALLEL)) {
      if (!this.budget.allows("matches")) return;
      await Promise.all(
        part.map(async (id) => {
          const body = bodies.get(id);
          if (!body) return;
          try {
            const v = await judge(this.ai, profile, body, model, turned);
            this.budget.spend("matches", v.neurons);
            seen(id, v.score);
          } catch {}
        })
      );
    }
  }

  async read(profile: Profile, ids: number[]): Promise<void> {
    if (this.reading.has(profile.id) || !ids.length || !this.budget.allows("matches")) return;
    const state: Reading = { done: 0, of: ids.length };
    this.reading.set(profile.id, state);
    try {
      const bodies = this.store.notices(ids);
      const first = new Map<number, number>();
      for (const [wave, part] of chunk(ids, WAVE).entries()) {
        let best = 0;
        await this.pass(profile, part, bodies, QUICK, (id, score) => {
          first.set(id, score);
          best = Math.max(best, score);
          this.put(profile, id, { a: score, b: null });
          state.done++;
        });
        if (!this.budget.allows("matches")) break;
        if (wave > 0 && best < KEEP_GOING) {
          for (const id of ids.slice((wave + 1) * WAVE)) this.put(profile, id, { a: 0, b: null });
          state.of = state.done;
          break;
        }
      }
      const again = [...first].filter(([, s]) => s >= SECOND_FLOOR).sort((x, y) => y[1] - x[1]).slice(0, SECOND).map(([id]) => id);
      state.of += again.length;
      await this.pass(profile, again, bodies, CAREFUL, (id, score) => {
        this.put(profile, id, { a: first.get(id) ?? score, b: score });
        state.done++;
      });
    } finally {
      this.reading.delete(profile.id);
      this.budget.save();
    }
  }

  async quick(profile: Pick<Profile, "summary" | "offers" | "not">, ids: number[]): Promise<Map<number, number>> {
    const bodies = this.store.notices(ids);
    const out = new Map<number, number>();
    for (const part of chunk(ids, PARALLEL)) {
      if (!this.budget.allows("matches")) break;
      await Promise.all(
        part.map(async (id) => {
          const body = bodies.get(id);
          if (!body) return;
          try {
            const v = await judge(this.ai, profile, body, QUICK);
            this.budget.spend("matches", v.neurons);
            out.set(id, v.score);
          } catch {}
        })
      );
    }
    this.budget.save();
    return out;
  }

  alive(id: number): boolean {
    return this.live.byId.has(id);
  }
}
