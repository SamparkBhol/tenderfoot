import { clip } from "../lib/util";
import type { Chunk } from "./chunks";
import { alike } from "./read";
import type { Loose, Need, NeedKind } from "./types";

const HARD =
  /\b(must|shall|mandatory|(?:is|are) required to|no later than|must not|not exceed|will be (?:rejected|excluded|disqualified))\b|\b(muss|müssen|zwingend|mindestens|sind .{0,60}(?:vorzulegen|einzureichen|beizufügen))\b|\b(doit|doivent|devra|devront|obligatoirement|au minimum)\b|\b(deberá|deberán|debe|deben|obligatori[oa]s?)\b|\b(dovrà|dovranno|deve|devono)\b|\b(moet|moeten|dient|dienen)\b|\b(musi|muszą|należy|zobowiązan[yi])\b|\b(deverá|deverão)\b|應|須|必須/i;
const SOFT =
  /\b(should|(?:is|are) (?:invited|expected|requested|asked) to|needs? to|(?:please|to) (?:provide|submit|include|attach|complete)|provide|submit|include|sollte\w*|devrait|devraient|debería\w*|dovrebbe\w*|zou|zouden|powin\w+)\b/i;
const WHO =
  /\b(consultants?|firms?|expressions? of interest|eois?|bid(?:der|ders|s)?|tender(?:er|ers|s)?|supplier|suppliers|applicants?|offerors?|proponents?|respondents?|candidates?|participants?|proposals?|submissions?|responses?|offers?|quotations?|you|your)\b|\b(bieter|bewerber|angebot\w*|unternehmen)\b|\b(soumissionnaires?|candidats?|offres?)\b|\b(licitador\w*|oferentes?|ofertas?|proponentes?)\b|\b(offerent[ei]|concorrent[ei]|offert[ae])\b|\b(inschrijver\w*|inschrijving|gegadigde\w*)\b|\b(wykonawc\w*|ofert\w*)\b|投標|廠商/i;
const LATER = /\b(the contractor|the consultant (?:shall|will|must)|the client (?:shall|will)|during the (?:contract|term)|after (?:award|contract signature)|invoice|payment terms|liquidated damages|governing law|terminat)/i;
const FORM = /\b(forms?|declarations?|annex|appendix|template|signed|sign|statement of|affidavit|power of attorney|formular\w*|formblatt|erklärung\w*|formulaire|déclaration|formulario|declaración|modulo|dichiarazione|formulier|oświadczeni\w*)\b/i;
const PROOF =
  /\b(evidence|proof|certificat\w*|certified|turnover|insurance|experience|references?|registered|registration|licen[cs]e\w*|accredit\w*|qualified|qualifications?|iso|financial statements?|nachweis\w*|referenz\w*|umsatz|versicherung|attestation|chiffre d'affaires|assurance|références|acreditar|solvencia|seguro|fatturato|esperienza|omzet|verzekering|doświadczenie)\b/i;
const WRITE = /\b(describe|explain|demonstrate|set out|outline|detail|method statement|approach|methodology|work ?plan|propose|narrative|case stud\w*|beschreib\w*|darstell\w*|konzept|décri\w*|mémoire|describir|memoria|descrivere|relazione|beschrijf\w*|plan van aanpak|opis\w*)\b/i;

export function kindOf(text: string): NeedKind {
  if (WRITE.test(text)) return "answer";
  if (PROOF.test(text)) return "proof";
  if (FORM.test(text)) return "form";
  return "rule";
}

const BULLET = /^\s*(?:[•●▪–*o-]\s|\(?(?:\d{1,2}(?:\.\d{1,2}){0,3}|[a-z]|[ivx]{1,4})[).]?\s+\p{Lu}|\(?[a-z0-9]{1,3}\)\s)/u;

export function reflow(text: string): string[] {
  const out: string[] = [];
  let now = "";
  let last = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const ended = /[.;:!?。；]$/.test(last) || last.endsWith("|") || line.startsWith("|");
    const heading = last.length > 0 && last.length < 44 && /^\p{Lu}/u.test(line) && !/\b(?:of|the|and|or|to|in|for|by|a|an|with|de|la|der|die|und)$/i.test(last) && !/,$/.test(last);
    if (now && (BULLET.test(line) || ended || heading)) {
      out.push(now);
      now = "";
    }
    now = now ? `${now} ${line}` : line;
    last = line;
  }
  if (now) out.push(now);
  return out;
}

export function sweep(chunks: Chunk[], soft = false): Loose[] {
  const out: Loose[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    const lines = reflow(c.text).flatMap((l) => l.split(/(?<=[.;。；])\s+(?=[\p{Lu}(\d•])/u));
    for (const raw of lines) {
      const text = raw.replace(/^[\s•●▪–*-]+/, "").trim();
      if (text.length < 30 || text.length > 700 || !(HARD.test(text) || (soft && SOFT.test(text))) || !WHO.test(text) || LATER.test(text)) continue;
      const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text: clip(text, 420), kind: kindOf(text), doc: c.doc, page: c.page });
    }
  }
  return out;
}

export function uncovered(all: Loose[], needs: Pick<Need, "quote" | "need">[]): Loose[] {
  return all.filter((l) => !needs.some((n) => alike(l.text, n.quote) >= 0.7 || alike(l.text, n.need) >= 0.75));
}
