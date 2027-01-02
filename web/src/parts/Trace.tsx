import { useState, type ReactNode } from "react";
import type { Answer, ProofText } from "../types";

const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.,-]*[\p{L}\p{N}]|\d/gu) ?? []).filter((w) => w.length > 3 || /\d/.test(w)));

function Shared({ text, claim }: { text: string; claim: string }): ReactNode {
  const wanted = words(claim);
  return text.split(/(\s+)/).map((t, i) => {
    const bare = t.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    return bare && wanted.has(bare) ? <b key={i}>{t}</b> : t;
  });
}

function Card({ proof, claim, on }: { proof: ProofText; claim: string; on: boolean }) {
  return (
    <li className={on ? "on" : ""}>
      <span className="proof-no">{proof.id}</span>
      <div>
        <strong>{proof.title}</strong>
        <p>{on ? <Shared text={proof.text} claim={claim} /> : proof.text}</p>
      </div>
    </li>
  );
}

export function Trace({ answer }: { answer: Answer }) {
  const shown = answer.sentences.filter((s) => s.state !== "missing");
  const first = shown.findIndex((s) => s.state === "proven");
  const [at, setAt] = useState(first);
  const now = shown[at];
  const used = answer.sources.filter((p) => shown.some((s) => s.proof.includes(p.id)));
  const why = now?.state === "open" ? now.why : undefined;
  return (
    <div className="trace">
      <p className="trace-text">
        {shown.map((s, i) => (
          <span key={i} className={`claim ${s.state}${i === at ? " on" : ""}`} onClick={() => s.state !== "plain" && setAt(i)}>
            {s.text}
            {s.state === "plain" ? null : (
              <button type="button" aria-pressed={i === at} aria-label={s.state === "open" ? "Why this has no proof" : `Show proof ${s.proof.join(" and ")}`} onClick={() => setAt(i)}>
                {s.state === "open" ? "?" : s.proof.join(", ")}
              </button>
            )}{" "}
          </span>
        ))}
      </p>
      {why ? <p className="trace-why">{why}. Add proof for it, reword it or take it out.</p> : null}
      {used.length ? (
        <ul className="proofs">
          {used.map((p) => (
            <Card key={p.id} proof={p} claim={now?.text ?? ""} on={!!now?.proof.includes(p.id)} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
