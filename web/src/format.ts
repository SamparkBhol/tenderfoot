import type { Item } from "./types";

const regions = new Intl.DisplayNames(["en"], { type: "region" });
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const SOURCES: Record<string, string> = {
  ted: "Tenders Electronic Daily, EU",
  fts: "Find a Tender, UK",
  cf: "Contracts Finder, UK",
  sco: "Public Contracts Scotland",
  grants: "Grants.gov, US",
  wb: "World Bank projects",
  ca: "CanadaBuys, Canada",
  za: "eTenders, South Africa",
  co: "SECOP II, Colombia",
  fr: "BOAMP, France",
  au: "AusTender, Australia",
  vic: "Tenders VIC, Australia",
  act: "Tenders ACT, Australia",
  sg: "GeBIZ, Singapore",
  tw: "Government e-Procurement, Taiwan",
  aiib: "Asian Infrastructure Investment Bank",
  eu: "EU Funding and Tenders Portal"
};

export function country(code: string): string {
  if (!code || code === "ZZ") return "";
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

export function day(iso: string | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso + "T00:00:00Z");
  return Number.isNaN(t) ? iso : dateFormat.format(t);
}

export function daysLeft(deadline: string | undefined): number | null {
  if (!deadline) return null;
  const t = Date.parse(deadline + "T00:00:00Z");
  if (Number.isNaN(t)) return null;
  return Math.floor((t - Date.now()) / 86400000) + 1;
}

export function countdown(deadline: string | undefined, until?: string): { figure: string; unit: string } {
  if (!deadline && until) return { figure: "Open", unit: "see notice for the date" };
  const d = daysLeft(deadline);
  if (d === null) return { figure: "Open", unit: "no closing date" };
  if (d < 0) return { figure: "Closed", unit: day(deadline) };
  if (d === 0) return { figure: "Today", unit: "last day" };
  if (d <= 90) return { figure: String(d), unit: d === 1 ? "day left" : "days left" };
  return { figure: String(Math.round(d / 30)), unit: "months left" };
}

export function euros(value: number | undefined): string {
  if (!value) return "";
  if (value >= 1e9) return `€${(value / 1e9).toFixed(1).replace(/\.0$/, "")}bn`;
  if (value >= 1e6) return `€${(value / 1e6).toFixed(1).replace(/\.0$/, "")}m`;
  if (value >= 1e4) return `€${Math.round(value / 1000)}k`;
  return `€${Math.round(value).toLocaleString("en")}`;
}

export function original(item: Pick<Item, "amount" | "currency">): string {
  if (!item.amount || !item.currency || item.currency === "EUR") return "";
  return `${Math.round(item.amount).toLocaleString("en")} ${item.currency}`;
}

export type Grade = "few" | "typical" | "crowded" | "unknown";

export function grade(item: Pick<Item, "bids">): Grade {
  if (!item.bids) return "unknown";
  if (item.bids <= 2) return "few";
  if (item.bids >= 6) return "crowded";
  return "typical";
}

export const GRADES: Record<Grade, string> = {
  few: "Few bidders",
  typical: "Average competition",
  crowded: "Crowded",
  unknown: "Not enough history"
};

export function place(item: Pick<Item, "city" | "country">): string {
  return [item.city, country(item.country)].filter(Boolean).join(", ");
}

export function calm(title: string): string {
  const letters = title.replace(/[^\p{L}]/gu, "");
  if (title.trim().split(/\s+/).length < 4) return title;
  if (letters.length < 16 || letters.replace(/[^\p{Lu}]/gu, "").length / letters.length < 0.75) return title;
  const lower = title.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export const heading = (item: Pick<Item, "title" | "titleEn">): string => calm(item.titleEn ?? item.title);

export function resetTime(): string {
  const next = new Date();
  next.setUTCHours(24, 0, 0, 0);
  return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).format(next);
}
