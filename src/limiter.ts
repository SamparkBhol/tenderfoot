export class Limiter {
  private hits = new Map<string, number[]>();

  allow(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) for (const k of [...this.hits.keys()].slice(0, 2500)) this.hits.delete(k);
    return true;
  }
}
