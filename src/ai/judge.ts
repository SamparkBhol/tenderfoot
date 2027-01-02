import { clip } from "../lib/util";
import type { Draft } from "../match/profile";
import type { Notice } from "../model";

export const QUICK = "@cf/cloudflare/clef-flash";
export const CAREFUL = "@cf/cloudflare/clef-2";
const RATE: Record<string, number> = { [QUICK]: 3455, [CAREFUL]: 21818 };

const QUESTIONS = {
  fit: {
    type: "score",
    instructions: "Judge whether this company should bid on this notice. Compare what the buyer is actually purchasing with what the company sells.",
    criteria: [
      "No. The buyer wants something the company does not sell",
      "Weak. Same sector or topic, but a different product or service is being purchased",
      "Possible. The company could deliver a real part of it, or all of it with some extra work",
      "Yes. The purchase is directly what this company sells"
    ]
  }
};

export interface Verdict {
  score: number;
  neurons: number;
}

export type Seller = Pick<Draft, "summary" | "offers" | "not">;

export async function judge(ai: Ai, company: Seller, notice: Notice, model: string, rejected: string[] = []): Promise<Verdict> {
  const state = {
    company: {
      does: company.summary,
      sells: company.offers.map((o) => `${o.what} (${o.kind})`),
      does_not_sell: company.not,
      ...(rejected.length ? { turned_down_before: rejected } : {})
    },
    notice: {
      title: clip(notice.titleEn ?? notice.title, 260),
      category: notice.label ?? "",
      buyer: `${clip(notice.buyer, 80)}, ${notice.country}`,
      type: notice.kind,
      description: clip(notice.summary, 520)
    }
  };
  const res = (await ai.run(model as never, { model: model.split("/").pop(), state, questions: QUESTIONS } as never)) as {
    answers?: { fit?: { score?: number } };
    usage?: { input_tokens?: number };
  };
  const score = res.answers?.fit?.score;
  if (typeof score !== "number") throw new Error("no score");
  return { score, neurons: ((res.usage?.input_tokens ?? 600) * RATE[model]) / 1e6 };
}
