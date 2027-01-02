export const SOURCES = ["ted", "fts", "cf", "grants", "eu", "wb", "ca", "za", "co", "fr", "sco", "au", "vic", "act", "sg", "tw", "aiib"] as const;
export type SourceId = (typeof SOURCES)[number];
export const KINDS = ["tender", "grant"] as const;
export type Kind = (typeof KINDS)[number];

export interface Notice {
  key: string;
  source: SourceId;
  kind: Kind;
  title: string;
  titleEn?: string;
  label?: string;
  lang: string;
  summary: string;
  buyer: string;
  country: string;
  city?: string;
  cpv: string[];
  published: string;
  deadline?: string;
  until?: string;
  value?: number;
  amount?: number;
  currency?: string;
  procedure?: string;
  nature?: string;
  sme?: boolean;
  access?: string;
  url: string;
  docs?: string;
}

export interface Env {
  AI: Ai;
  CATALOG: DurableObjectNamespace<import("./catalog").Catalog>;
  ASSETS?: Fetcher;
  ADMIN_KEY?: string;
}
