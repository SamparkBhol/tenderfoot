import { STRONG_MODEL, chat, converse, parseList, type Tool } from "../ai/llm";
import { clip } from "../lib/util";
import { FACT_KEYS, type Profile } from "../match/profile";
import type { Notice } from "../model";
import { fullNotice, sourceText, type FullNotice } from "./source";

export type Status = "met" | "not_met" | "unknown";

export interface Requirement {
  topic: string;
  need: string;
  quote: string;
  hard: boolean;
  form: boolean;
  status: Status;
  why: string;
  fact?: string;
  ask?: string;
}

export interface Question {
  fact: string;
  ask: string;
}

export interface Partner {
  name: string;
  title: string;
  country: string;
  url: string;
  size?: string;
}

export interface Task {
  date: string;
  what: string;
}

export type Call = "bid" | "answer" | "partner" | "read";

export interface Run {
  state: "running" | "done" | "failed";
  started: number;
  steps: { at: number; text: string }[];
  call?: Call;
  headline?: string;
  reason?: string;
  risks: string[];
  requirements: Requirement[];
  questions: Question[];
  partners: Partner[];
  plan: Task[];
  languages: string[];
  questionsBy?: string;
  submitUrl?: string;
  docsUrl?: string;
  months?: number;
  official: boolean;
  outline?: { heading: string; points: string[] }[];
  neurons: number;
  error?: string;
}

export interface AnalystDeps {
  ai: Ai;
  bids: number;
  winners: (country: string) => Promise<Partner[]>;
  spend: (neurons: number) => void;
  save: (run: Run) => void;
}

const EXTRACT = `You read an official tender notice and list what a bidder must have or show. Reply with a JSON array only, at most 9 items:
[{"topic": "turnover"|"references"|"certificate"|"staff"|"insurance"|"registration"|"guarantee"|"language"|"location"|"delivery"|"other", "need": string, "quote": string, "hard": boolean, "form": boolean}]
need: one short plain English sentence.
quote: the exact words from the notice that say so, copied without changes, in the original language, at most 25 words.
hard: true if a bidder without it would be ruled out.
form: true if it is only paperwork that any honest, registered company can supply, such as a self declaration, a company register extract or naming a contact person.
Leave out exclusion grounds that apply to everyone, such as bankruptcy, unpaid tax, corruption or sanctions, and sentences that only point to the documents.`;

const NUMBERED = "\nThe text is a numbered list of what this buyer asks for. Return at least one item for every number, merging only exact repeats.";
const MAYBE = "\nIf the notice states no such needs, reply with [].";

const AGENT = `You are a careful bid analyst working for the company below. Work through the numbered requirements one at a time with set_status.
Use only the company facts given. A status of met or not_met must name the fact it rests on. If the facts do not cover a requirement, the status is unknown and you call ask_company with one short question the company can answer in a few words.
If a requirement is not met, call find_partners once.
When every requirement has a status, call finish. Never invent facts.`;

const TOOLS: Tool[] = [
  {
    name: "set_status",
    description: "Record whether the company meets one requirement.",
    parameters: {
      type: "object",
      properties: {
        requirement: { type: "integer" },
        status: { type: "string", enum: ["met", "not_met", "unknown"] },
        fact: { type: "string", enum: [...FACT_KEYS, "offers", "none"], description: "The company fact this rests on." },
        why: { type: "string", description: "One short sentence." }
      },
      required: ["requirement", "status", "fact", "why"]
    }
  },
  {
    name: "ask_company",
    description: "Ask the company for one missing fact.",
    parameters: {
      type: "object",
      properties: { requirement: { type: "integer" }, question: { type: "string" } },
      required: ["requirement", "question"]
    }
  },
  {
    name: "find_partners",
    description: "List firms that won similar public contracts in the past year.",
    parameters: { type: "object", properties: { country: { type: "string", description: "Two letter country code of the buyer." } }, required: ["country"] }
  },
  {
    name: "finish",
    description: "End the review.",
    parameters: {
      type: "object",
      properties: {
        role: { type: "string", enum: ["lead", "partner"], description: "lead if what is bought matches what the company offers, partner if the company could only deliver a part." },
        reason: { type: "string", description: "One or two short sentences on how the purchase lines up with what the company offers. Do not comment on missing information or company size." }
      },
      required: ["role", "reason"]
    }
  }
];

const HURDLES = new Set(["turnover", "references", "insurance", "guarantee"]);
const MAX_TURNS = 12;
const LISTING = new Set(["Right to trade", "Financial standing", "Ability and experience", "Quality and environment schemes", "What bidders must show", "Guarantee"]);
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function quoted(quote: string, source: string): boolean {
  const q = plain(quote);
  if (q.length < 8) return false;
  const s = plain(source);
  if (s.includes(q)) return true;
  const w = q.split(" ");
  if (w.length < 6) return false;
  let hit = 0;
  for (let i = 0; i + 4 <= w.length; i++) if (s.includes(w.slice(i, i + 4).join(" "))) hit++;
  return hit / (w.length - 3) >= 0.7;
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export function planFor(deadline: string | undefined, questionsBy: string | undefined, unknowns: number, now = new Date()): Task[] {
  const today = now.toISOString().slice(0, 10);
  if (!deadline) return [{ date: today, what: "Ask the buyer when bids close, because the notice gives no date" }];
  const left = Math.round((Date.parse(deadline) - Date.parse(today)) / 86400000);
  if (left < 0) return [];
  const at = (share: number) => addDays(today, Math.max(0, Math.floor(left * share)));
  const tasks: Task[] = [
    { date: today, what: unknowns ? "Answer the open questions and download the tender documents" : "Download the tender documents" },
    { date: at(0.1), what: "Decide whether to bid and who leads it" },
    { date: at(0.55), what: "Finish the first full draft and the price" },
    { date: at(0.8), what: "Collect signed forms, certificates and references" },
    { date: addDays(deadline, -Math.min(2, left)), what: "Submit early, portals are busy on the last day" },
    { date: deadline, what: "Bids close" }
  ];
  if (questionsBy && questionsBy >= today && questionsBy <= deadline) tasks.push({ date: questionsBy, what: "Last day to send questions to the buyer" });
  return tasks.sort((a, b) => a.date.localeCompare(b.date));
}

export function decide(run: Run, role: string): { call: Call; headline: string } {
  const r = run.requirements.filter((x) => !x.form);
  const failed = r.filter((x) => x.hard && x.status === "not_met").length;
  const open = r.filter((x) => x.status === "unknown").length;
  if (failed) return { call: "partner", headline: failed === 1 ? "You miss one hard requirement, so you would need a partner" : `You miss ${failed} hard requirements, so you would need a partner` };
  if (!run.requirements.length) return { call: "read", headline: "The notice lists no requirements, so read the tender documents next" };
  if (open) return { call: "answer", headline: open === 1 ? "One question decides whether you can bid" : `${open} questions decide whether you can bid` };
  if (role === "partner") return { call: "partner", headline: "Better with a partner than on your own" };
  return { call: "bid", headline: r.length ? "You meet everything the notice lists" : "Only standard paperwork is asked for" };
}

const ASK: Record<string, [string, string]> = {
  turnover: ["revenue", "What was your yearly revenue in each of the last three years?"],
  references: ["references", "Which similar projects have you delivered, for whom and when?"],
  certificate: ["certificates", "Which certificates do you hold?"],
  staff: ["staff", "How many people work for you, and in which roles?"],
  insurance: ["insurance", "What does your liability insurance cover?"],
  language: ["languages", "Which languages can you work in?"],
  location: ["country", "Where are your offices?"]
};

export function risksFor(run: Run, notice: Notice, profile: Profile, bids: number, now = new Date()): string[] {
  const out: string[] = [];
  const today = now.toISOString().slice(0, 10);
  const left = notice.deadline ? Math.round((Date.parse(notice.deadline) - Date.parse(today)) / 86400000) : null;
  if (left !== null && left >= 0 && left < 15) out.push(left < 2 ? "The deadline is almost here" : `Only ${left} days are left`);
  const own = (profile.facts.languages ?? "English").toLowerCase();
  if (run.languages.length && !run.languages.some((l) => own.includes(l.toLowerCase()))) out.push(`The bid has to be written in ${run.languages.slice(0, 3).join(" or ")}`);
  if (run.questionsBy && run.questionsBy < today) out.push("The time for questions to the buyer has passed");
  if (run.requirements.some((r) => r.topic === "guarantee")) out.push("The buyer asks for a financial guarantee");
  if (bids >= 6) out.push(`Similar contracts usually draw ${bids} bidders`);
  return out;
}

function factSheet(p: Profile): string {
  const lines = FACT_KEYS.filter((k) => p.facts[k]).map((k) => `${k}: ${p.facts[k]}`);
  return [`name: ${p.name}`, `does: ${p.summary}`, `offers: ${p.offers.map((o) => o.what).join("; ")}`, ...lines, `facts not given: ${FACT_KEYS.filter((k) => !p.facts[k]).join(", ") || "none"}`].join("\n");
}

export async function analyse(d: AnalystDeps, profile: Profile, notice: Notice, run: Run): Promise<void> {
  const spend = (n: number) => {
    run.neurons += n;
    d.spend(n);
  };
  const step = (text: string) => {
    run.steps.push({ at: Date.now(), text });
    d.save(run);
  };
  step("Opening the official notice");
  const full: FullNotice = await fullNotice(notice);
  Object.assign(run, { languages: full.languages, questionsBy: full.questionsBy, submitUrl: full.submitUrl, docsUrl: full.docsUrl, months: full.months, official: full.official });
  const source = sourceText(full);
  step(full.official ? `Read ${full.passages.length} sections of the full notice` : "The full notice is not available here, so I am using its summary");

  const listedInNotice = full.passages.filter((p) => LISTING.has(p.head));
  const numbered = listedInNotice.slice(0, 9).map((p, i) => `${i + 1}. ${p.text}`).join("\n");
  const extract = async () => {
    const reply = await chat(
      d.ai,
      EXTRACT + (numbered ? NUMBERED : MAYBE),
      `Title: ${notice.title}\nBuyer: ${notice.buyer}, ${notice.country}\n${numbered || source}`,
      2600,
      STRONG_MODEL
    ).catch(() => null);
    if (reply) spend(reply.neurons);
    return parseList<Partial<Requirement>>(reply?.text ?? "")
      .filter((r) => typeof r.need === "string" && typeof r.quote === "string")
      .map((r) => ({ ...r, quote: r.quote!.replace(/^\s*(\[[^\]]*\]|\d+\.)\s*/, "") }));
  };
  let listed = await extract();
  if (!listed.length && listedInNotice.length) listed = await extract();
  run.requirements = listed
    .filter((r) => quoted(r.quote!, source))
    .slice(0, 9)
    .map((r) => ({ topic: clip(String(r.topic ?? "other"), 20), need: clip(r.need!, 220), quote: clip(r.quote!, 260), hard: r.hard !== false, form: r.form === true && !HURDLES.has(String(r.topic)), status: "unknown" as Status, why: "" }));
  const dropped = listed.length - run.requirements.length;
  if (!run.requirements.length && listedInNotice.length)
    run.requirements = listedInNotice.slice(0, 6).map((p) => ({ topic: "other", need: clip(p.text, 220), quote: clip(p.text, 260), hard: true, form: false, status: "unknown" as Status, why: "" }));
  step(
    run.requirements.length
      ? `Found ${run.requirements.length} ${run.requirements.length === 1 ? "requirement" : "requirements"}${dropped ? ` and threw out ${dropped} I could not trace to the text` : ""}`
      : "The notice itself lists no specific requirements"
  );

  const hurdles = run.requirements.filter((r) => !r.form);
  const messages: unknown[] = [
    { role: "system", content: AGENT },
    {
      role: "user",
      content: `Company facts\n${factSheet(profile)}\n\nNotice: ${notice.titleEn ?? notice.title}\nBuyer country: ${notice.country}\nValue: ${notice.value ? `about EUR ${notice.value}` : "not stated"}\nDuration: ${full.months ? `${full.months} months` : "not stated"}\nBid languages: ${full.languages.join(", ") || "not stated"}\nAbout: ${clip(notice.summary, 700)}\n\nRequirements\n${hurdles.map((r, i) => `${i + 1}. ${r.need}`).join("\n") || "none, call finish now"}`
    }
  ];
  let role = "";
  for (let turn = 0; turn < MAX_TURNS && !role; turn++) {
    const t = await converse(d.ai, messages, TOOLS, 900)
      .catch(() => converse(d.ai, messages, TOOLS, 900))
      .catch((e) => {
        console.error(e);
        return null;
      });
    if (!t) break;
    spend(t.neurons);
    if (!t.calls.length) {
      if (hurdles.length && hurdles.every((r) => r.why)) break;
      messages.push({ role: "assistant", content: t.text }, { role: "user", content: "Use the tools. Set a status for each remaining requirement, then call finish." });
      continue;
    }
    messages.push(t.raw);
    for (const c of t.calls) {
      let result = "ok";
      if (c.name === "set_status") {
        const r = hurdles[Number(c.args.requirement) - 1];
        if (!r) result = "no such requirement";
        else {
          const fact = String(c.args.fact ?? "none");
          const backed = fact === "offers" || !!profile.facts[fact as never];
          const wanted = String(c.args.status) as Status;
          r.status = wanted === "unknown" || backed ? wanted : "unknown";
          r.fact = backed ? fact : undefined;
          r.why = clip(String(c.args.why ?? ""), 220) || "Checked";
          if (wanted !== r.status) {
            r.why = "Your facts do not cover this yet.";
            result = "recorded as unknown, because that fact was not given. Ask the company.";
          }
          step(`Checked: ${clip(r.need, 90)}`);
        }
      } else if (c.name === "ask_company") {
        const r = hurdles[Number(c.args.requirement) - 1];
        if (r) r.ask = clip(String(c.args.question ?? ""), 180);
      } else if (c.name === "find_partners") {
        step("Looking for firms that won similar contracts");
        run.partners = await d.winners(notice.country).catch(() => []);
        result = run.partners.length ? run.partners.map((p) => `${p.name} (${p.country}${p.size ? ", " + p.size : ""})`).join("; ") : "none found";
      } else if (c.name === "finish") {
        role = String(c.args.role ?? "lead");
        run.reason = clip(String(c.args.reason ?? ""), 420);
      } else result = "unknown tool";
      messages.push({ role: "tool", tool_call_id: c.id, content: result });
    }
  }
  for (const r of run.requirements) {
    if (r.form) {
      r.why = "Paperwork to prepare for the bid.";
      continue;
    }
    if (!r.why || r.status === "unknown") r.why = "Your facts do not cover this yet.";
    if (r.status !== "unknown") continue;
    const [fact, ask] = ASK[r.topic] ?? ["other", r.ask || `Can you show this: ${r.need}`];
    if (!run.questions.some((q) => q.fact === fact)) run.questions.push({ fact, ask });
  }
  run.risks = risksFor(run, notice, profile, d.bids);
  const verdict = decide(run, role || "lead");
  run.call = verdict.call;
  run.headline = verdict.headline;
  if (verdict.call === "partner" && !run.partners.length) run.partners = await d.winners(notice.country).catch(() => []);
  run.plan = planFor(notice.deadline, full.questionsBy, run.questions.length);
  run.state = "done";
  step("Finished");
}

const OUTLINE = `You help a small company plan a bid. Write an outline it can fill in, in plain English. Reply with a JSON array only, 4 to 6 items: [{"heading": string, "points": string[]}]. Each item has 2 to 4 short points saying what to write, tied to what this buyer asks for and what this company offers. Where the company facts do not say something, write a point that starts with "Add". Never invent numbers, clients or certificates.`;

export async function outline(ai: Ai, profile: Profile, notice: Notice, run: Run): Promise<{ outline: NonNullable<Run["outline"]>; neurons: number }> {
  const user = `Company facts\n${factSheet(profile)}\n\nNotice: ${notice.titleEn ?? notice.title}\nBuyer: ${notice.buyer}, ${notice.country}\nAbout: ${clip(notice.summary, 1200)}\nRequirements:\n${run.requirements.map((r) => `- ${r.need} (${r.status})`).join("\n") || "not listed in the notice"}`;
  const reply = await chat(ai, OUTLINE, user, 1400, STRONG_MODEL);
  const rows = parseList<{ heading?: unknown; points?: unknown }>(reply.text)
    .filter((r) => typeof r.heading === "string" && Array.isArray(r.points))
    .map((r) => ({ heading: clip(r.heading as string, 90), points: (r.points as unknown[]).filter((p) => typeof p === "string").map((p) => clip(p as string, 220)).slice(0, 5) }))
    .slice(0, 7);
  return { outline: rows, neurons: reply.neurons };
}
