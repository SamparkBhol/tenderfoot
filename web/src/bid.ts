import type { Answer, Bid, Need, NeedKind } from "./types";

export const GROUPS: { kind: NeedKind; title: string; about: string }[] = [
  { kind: "proof", title: "Prove", about: "What you have to show you have" },
  { kind: "answer", title: "Write", about: "What you have to describe" },
  { kind: "form", title: "Fill in", about: "Papers to complete and sign" },
  { kind: "rule", title: "Follow", about: "How the bid has to be put together" }
];

export const writes = (n: Need) => n.kind === "answer" || n.kind === "proof";

export function textOf(a: Answer | undefined): string {
  if (!a) return "";
  return a.edited ?? a.sentences.filter((s) => s.state !== "missing").map((s) => s.text).join(" ");
}

export type Stand = "ready" | "open" | "draft" | "none";

export function standing(n: Need, a: Answer | undefined): Stand {
  if (a?.done) return "ready";
  if (!writes(n) || !a || !textOf(a).trim()) return a?.sentences.length ? "open" : "none";
  return a.edited === undefined && a.sentences.some((s) => s.state === "open" || s.state === "missing") ? "open" : "draft";
}

export const STANDS: Record<Stand, string> = { ready: "Ready", open: "Needs something from you", draft: "Drafted, check it", none: "Not started" };

export function tally(bid: Bid) {
  const all = bid.needs.map((n) => standing(n, bid.answers[n.id]));
  const count = (s: Stand) => all.filter((x) => x === s).length;
  const claims = bid.needs.reduce((t, n) => {
    const a = bid.answers[n.id];
    return t + (a && !a.done && a.edited === undefined ? a.sentences.filter((s) => s.state === "open" || s.state === "missing").length : 0);
  }, 0);
  return { of: all.length, ready: count("ready"), open: count("open"), draft: count("draft"), none: count("none"), claims };
}

export function verdict(score: number): string {
  if (score < 0.75) return "A strict reader would say this does not answer the request yet";
  if (score < 1.6) return "A strict reader would say this answers only part of the request";
  if (score < 2.4) return "A strict reader would say this answers it but needs more proof";
  return "A strict reader would say this answers the request in full";
}

export const where = (n: { doc: string; page: number }) => (n.doc ? `${n.doc}${n.page && n.doc !== "Official notice" ? `, page ${n.page}` : ""}` : "Added by you");
export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
