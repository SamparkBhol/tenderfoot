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

export interface Criterion {
  name: string;
  weight?: string;
  quote: string;
  doc: string;
  page: number;
}

export interface Sentence {
  text: string;
  proof: number[];
  state: "proven" | "open" | "plain" | "missing";
  why?: string;
}

export interface Source {
  id: number;
  title: string;
  text: string;
}

export interface Loose {
  text: string;
  kind: NeedKind;
  doc: string;
  page: number;
}

export interface Answer {
  sentences: Sentence[];
  sources: Source[];
  score?: number;
  edited?: string;
  done?: boolean;
  at: number;
}

export interface DocInfo {
  name: string;
  pages: number;
  parts: number;
}

export interface Bid {
  id: string;
  profile: string;
  notice: number;
  title: string;
  buyer: string;
  country: string;
  deadline?: string;
  docs: DocInfo[];
  state: "collecting" | "reading" | "ready" | "writing" | "failed";
  started?: number;
  steps: { at: number; text: string }[];
  needs: Need[];
  criteria: Criterion[];
  answers: Record<number, Answer>;
  loose: Loose[];
  parts: number;
  close: number;
  quick?: boolean;
  tries?: number;
  error?: string;
  created: number;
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
