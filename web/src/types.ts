export interface Reason {
  code: "match" | "won" | "bids" | "sme" | "flag" | "value";
  n?: number;
}

export interface Item {
  id: number;
  source: "ted" | "fts" | "cf" | "grants" | "eu";
  kind: "tender" | "grant";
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
  value?: number;
  amount?: number;
  currency?: string;
  procedure?: string;
  nature?: string;
  sme?: boolean;
  url: string;
  docs?: string;
  score?: number;
  sem?: number;
  bids?: number;
  smeRate?: number;
  similar: number;
  reasons?: Reason[];
  saved?: boolean;
  open: boolean;
}

export interface Profile {
  id: string;
  url?: string;
  name: string;
  summary: string;
  offers: string[];
  sectors: string[];
  created: number;
}

export interface Brief {
  what: string;
  who: string;
  needs: string[];
  watch: string;
}

export interface AwardItem {
  pub: string;
  date: string;
  country: string;
  value?: number;
  bids?: number;
  size?: string;
  title?: string;
  buyer?: string;
  winners?: string[];
  url: string;
}

export interface JobState {
  ok: string | null;
  error: string | null;
}

export interface Status {
  open: number;
  titled: number;
  awards: number;
  bySource: Record<string, number>;
  byKind: Record<string, number>;
  jobs: Record<string, JobState | null | boolean | number>;
  usage: { neurons: Record<string, number>; limits: { neurons: number } };
}

export interface Listing {
  total: number;
  items: Item[];
  profile?: Profile;
}
