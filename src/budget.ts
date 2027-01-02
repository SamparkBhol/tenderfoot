import { today } from "./lib/util";
import type { Store } from "./store";

export const LIMITS = { rows: 60000, neurons: 9200, ingest: 1500, translate: 900, briefs: 600, profiles: 1200, matches: 3600, agents: 1500, bids: 2800, lab: 1200 };
export type Spend = "ingest" | "translate" | "briefs" | "profiles" | "queries" | "matches" | "agents" | "bids" | "lab";

const ALWAYS = new Set<Spend>(["ingest", "queries"]);

interface Usage {
  day: number;
  rows: number;
  neurons: Record<string, number>;
}

export class Budget {
  private usage: Usage;
  private mark = 0;

  constructor(private store: Store) {
    const saved = store.get<Usage>("usage");
    this.usage = saved && saved.day === today() ? saved : { day: today(), rows: 0, neurons: {} };
    this.mark = store.rows;
  }

  private roll() {
    if (this.usage.day !== today()) this.usage = { day: today(), rows: 0, neurons: {} };
    this.usage.rows += this.store.rows - this.mark;
    this.mark = this.store.rows;
  }

  spend(kind: Spend, neurons: number) {
    this.roll();
    this.usage.neurons[kind] = (this.usage.neurons[kind] ?? 0) + neurons;
  }

  total(): number {
    return Object.values(this.usage.neurons).reduce((a, b) => a + b, 0);
  }

  allows(kind: Spend): boolean {
    this.roll();
    if (this.total() >= (ALWAYS.has(kind) ? LIMITS.neurons + 650 : LIMITS.neurons)) return false;
    const cap = (LIMITS as Record<string, number>)[kind];
    return cap === undefined || (this.usage.neurons[kind] ?? 0) < cap;
  }

  rowsLeft(): number {
    this.roll();
    return LIMITS.rows - this.usage.rows;
  }

  save() {
    this.roll();
    this.store.set("usage", this.usage);
  }

  snapshot() {
    this.roll();
    return {
      day: this.usage.day,
      rows: this.usage.rows,
      neurons: Object.fromEntries(Object.entries(this.usage.neurons).map(([k, v]) => [k, Math.round(v * 10) / 10])),
      limits: LIMITS
    };
  }
}
