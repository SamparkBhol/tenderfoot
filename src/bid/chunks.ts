import { clip } from "../lib/util";

export const CHUNK = 950;
export const MAX_CHUNKS = 1500;

export interface Chunk {
  doc: string;
  page: number;
  text: string;
}

export function cutPage(doc: string, page: number, raw: string): Chunk[] {
  const text = raw.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 25) return [];
  const out: Chunk[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + CHUNK);
    if (end < text.length) {
      const window = text.slice(at + Math.floor(CHUNK * 0.5), end);
      const sentence = [...window.matchAll(/[.;:!?。；]\s|\n\s*\n/g)].at(-1);
      const stop = sentence ? sentence.index + sentence[0].length - 1 : window.lastIndexOf("\n");
      if (stop > 0) end = at + Math.floor(CHUNK * 0.5) + stop + 1;
    }
    const part = text.slice(at, end).trim();
    if (part.length >= 25) out.push({ doc: clip(doc, 120), page, text: part });
    at = end;
  }
  return out;
}

const CUES =
  /\b(must|shall|required|mandatory|minimum|at least|no later than|evidence of|provide|submit|describe|demonstrate|explain|pages?|words)\b|\b(muss|müssen|mindestens|nachweis|vorzulegen|einzureichen|darzustellen|beschreiben)\b|\b(doit|doivent|obligatoire|au moins|fournir|justifi|décri|mémoire)\b|\b(deberá|deberán|mínimo|acreditar|presentar|describir|obligatori)\b|\b(dovrà|devono|minimo|presentare|descrivere)\b|\b(moet|dient|minimaal|aantonen|beschrijf)\b|\b(musi|należy|co najmniej|przedstawić|wykazać)\b|\b(deve|deverá|no mínimo|apresentar)\b|應|須|必須/i;

export const cueScore = (text: string): number => Math.min(0.06, (text.match(new RegExp(CUES.source, "gi")) ?? []).length * 0.012);
