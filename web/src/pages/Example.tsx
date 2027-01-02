import { useState } from "react";
import { Link } from "wouter";
import { EXAMPLE, EXAMPLE_COMPANY } from "../example";
import { useTitle } from "../hooks";
import { BidView, type BidActions } from "../parts/BidView";
import { remembered } from "../session";
import type { Answer, Bid } from "../types";

export function Example() {
  useTitle("An example bid");
  const [bid, setBid] = useState<Bid>(EXAMPLE);
  const mine = remembered();
  const change = (need: number, patch: Partial<Answer>) =>
    setBid((b) => ({ ...b, answers: { ...b.answers, [need]: { ...(b.answers[need] ?? { sentences: [], sources: [], at: Date.now() }), ...patch } } }));
  const act: BidActions = {
    write: async () => {},
    edit: async (need, text) => change(need, { edited: text ?? undefined }),
    done: async (need, on) => change(need, { done: on || undefined }),
    tell: async (need, text) => {
      const a = bid.answers[need];
      if (!a) return;
      const id = a.sources.length ? Math.max(...a.sources.map((s) => s.id)) + 1 : 1;
      change(need, {
        sources: [...a.sources, { id, title: "Your note", text }],
        sentences: [...a.sentences.filter((s) => s.state !== "missing"), { text, proof: [id], state: "proven" }],
        at: Date.now()
      });
    },
    add: async (n) =>
      setBid((b) => ({
        ...b,
        needs: [...b.needs, { id: Math.max(...b.needs.map((x) => x.id)) + 1, kind: n.kind ?? "answer", need: n.need ?? "", quote: n.quote ?? "", doc: n.doc ?? "", page: n.page ?? 0 }],
        loose: b.loose.filter((l) => l.text !== n.quote)
      })),
    drop: async () => {}
  };
  async function files(check: boolean) {
    const { bidFile, checkFile, download } = await import("../word");
    download(check ? checkFile(bid, EXAMPLE_COMPANY) : bidFile(bid, EXAMPLE_COMPANY), `${check ? "Check list" : "Bid"} example`);
  }
  return (
    <article className="page bid">
      <p className="example-note">This is an example. The council, the company and every fact in it are made up. You can click around and change it.</p>
      <header>
        <h1>{bid.title}</h1>
        <p className="where">
          <em>{bid.buyer}</em>
          <span>Bid by {EXAMPLE_COMPANY}</span>
        </p>
      </header>
      <p className="actions bid-do">
        <Link href={mine ? `/p/${mine.id}` : "/"} className="go">
          {mine ? "Start one of your own" : "Find a tender for your company"}
        </Link>
        <button type="button" className="keep big" onClick={() => files(false)}>
          Download the bid
        </button>
        <button type="button" className="plain" onClick={() => files(true)}>
          Download the check list
        </button>
      </p>
      <BidView bid={bid} busy={[]} act={act} demo />
    </article>
  );
}
