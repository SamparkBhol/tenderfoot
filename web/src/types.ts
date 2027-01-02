export type SourceId = "ted" | "fts" | "cf" | "grants" | "eu" | "wb" | "ca" | "za" | "co" | "fr" | "sco" | "au" | "vic" | "act" | "sg" | "tw" | "aiib";

export interface Item {
  id: number;
  source: SourceId;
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
  fit?: number;
  strong?: boolean;
  fresh?: boolean;
  bids?: number;
  smeRate?: number;
  similar: number;
  saved?: boolean;
  open: boolean;
}

export interface Offer {
  what: string;
  kind: string;
}

export type FactKey = "country" | "staff" | "revenue" | "founded" | "certificates" | "references" | "languages" | "insurance" | "other";
export type Facts = Partial<Record<FactKey, string>>;

export interface Profile {
  id: string;
  url?: string;
  name: string;
  summary: string;
  offers: Offer[];
  sectors: string[];
  titles: string[];
  not: string[];
  facts: Facts;
  hints: Facts;
  watch: boolean;
  created: number;
}

export interface Progress {
  done: number;
  of: number;
  running: boolean;
  paused: boolean;
}

export interface Change {
  notice: number;
  at: number;
  title: string;
  what: string;
}

export interface Matches {
  profile: Profile;
  total: number;
  items: Item[];
  progress: Progress;
  changes: Change[];
  unread: Item[];
}

export interface Listing {
  total: number;
  items: Item[];
  profile?: Profile;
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

export interface Requirement {
  topic: string;
  need: string;
  quote: string;
  hard: boolean;
  form: boolean;
  status: "met" | "not_met" | "unknown";
  why: string;
}

export interface Run {
  state: "running" | "done" | "failed";
  started: number;
  steps: { at: number; text: string }[];
  call?: "bid" | "answer" | "partner" | "read";
  headline?: string;
  reason?: string;
  risks: string[];
  requirements: Requirement[];
  questions: { fact: FactKey; ask: string }[];
  partners: { name: string; title: string; country: string; url: string; size?: string }[];
  plan: { date: string; what: string }[];
  languages: string[];
  questionsBy?: string;
  submitUrl?: string;
  docsUrl?: string;
  months?: number;
  official: boolean;
  outline?: { heading: string; points: string[] }[];
  error?: string;
}

export interface Named {
  name: string;
  country: string;
  count: number;
  url: string;
}

export interface Direction {
  profile: Profile;
  from: number;
  basis: number;
  value?: number;
  bids?: number;
  markets: { country: string; awards: number; value?: number; bids?: number; smallShare?: number; open: number }[];
  buyers: Named[];
  winners: Named[];
}

export interface JobState {
  ok: string | null;
  error: string | null;
}

export interface Status {
  open: number;
  awards: number;
  countries: number;
  bySource: Record<string, number>;
  byRegion: Record<string, number>;
  jobs: Record<string, JobState | null | boolean | number>;
  usage: { neurons: Record<string, number>; limits: { neurons: number } };
}

export type NeedKind = "answer" | "proof" | "form" | "rule";

export interface Need {
  id: number;
  kind: NeedKind;
  need: string;
  quote: string;
  doc: string;
  page: number;
  limit?: number;
  own?: boolean;
}

export interface Sentence {
  text: string;
  proof: number[];
  state: "proven" | "open" | "plain" | "missing";
  why?: string;
}

export interface ProofText {
  id: number;
  title: string;
  text: string;
}

export interface Answer {
  sentences: Sentence[];
  sources: ProofText[];
  score?: number;
  edited?: string;
  done?: boolean;
  at: number;
}

export interface Loose {
  text: string;
  kind: NeedKind;
  doc: string;
  page: number;
}

export interface Bid {
  id: string;
  profile: string;
  notice: number;
  title: string;
  buyer: string;
  country: string;
  deadline?: string;
  docs: { name: string; pages: number; parts: number }[];
  state: "collecting" | "reading" | "ready" | "writing" | "failed";
  steps: { at: number; text: string }[];
  needs: Need[];
  criteria: { name: string; weight?: string; quote: string; doc: string; page: number }[];
  answers: Record<number, Answer>;
  loose: Loose[];
  parts: number;
  close: number;
  quick?: boolean;
  later?: boolean;
}

export interface BidCard {
  id: string;
  notice: number;
  title: string;
  buyer: string;
  deadline?: string;
  needs: number;
  ready: number;
}

export interface Proof {
  title: string;
  parts: number;
  from: "site" | "own";
}
