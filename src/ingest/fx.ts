export type Rates = Record<string, number>;

export const FALLBACK: Rates = {
  EUR: 1, USD: 1.08, GBP: 0.85, PLN: 4.3, CZK: 25, SEK: 11.3, DKK: 7.46, NOK: 11.6, HUF: 395, RON: 4.97,
  BGN: 1.96, CHF: 0.95, ISK: 150, TRY: 38, JPY: 165, CAD: 1.48, AUD: 1.65, TWD: 35, COP: 4500, ZAR: 20, SGD: 1.45
};

export async function fetchRates(): Promise<Rates> {
  const res = await fetch("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml");
  if (!res.ok) throw new Error(`ecb ${res.status}`);
  const xml = await res.text();
  const rates: Rates = { EUR: 1 };
  for (const m of xml.matchAll(/currency='([A-Z]{3})'\s+rate='([0-9.]+)'/g)) rates[m[1]] = Number(m[2]);
  if (Object.keys(rates).length < 10) throw new Error("ecb parse");
  return rates;
}

export function toEur(amount: number, currency: string | undefined, rates: Rates): number {
  if (!(amount > 0)) return 0;
  const rate = rates[(currency || "EUR").toUpperCase()] ?? FALLBACK[(currency || "EUR").toUpperCase()];
  return rate ? amount / rate : 0;
}
