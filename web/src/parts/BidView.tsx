import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { GROUPS, STANDS, standing, tally, textOf, verdict, where, wordCount, writes } from "../bid";
import { resetTime } from "../format";
import type { Bid, Loose, Need } from "../types";
import { Waiting } from "./Shell";
import { Trace } from "./Trace";

export interface BidActions {
  write: (need: number) => Promise<void>;
  edit: (need: number, text: string | null) => Promise<void>;
  done: (need: number, on: boolean) => Promise<void>;
  tell: (need: number, text: string) => Promise<void>;
  add: (need: Partial<Need>) => Promise<void>;
  drop: (need: number) => Promise<void>;
}

function Editor({ need, start, onSave, onCancel }: { need: Need; start: string; onSave: (text: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(start);
  const [busy, setBusy] = useState(false);
  const count = wordCount(text);
  const over = !!need.limit && count > need.limit;
  return (
    <form
      className="writing"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        onSave(text).finally(() => setBusy(false));
      }}
    >
      <label>
        <span>Your answer</span>
        <textarea rows={11} value={text} onChange={(e) => setText(e.target.value)} maxLength={12000} />
      </label>
      <p className={over ? "count-over" : "muted"}>{need.limit ? `${count} of ${need.limit} words${over ? ". The buyer may stop reading at the limit" : ""}` : `${count} words`}</p>
      <p className="actions">
        <button type="submit" className="go small" disabled={busy}>
          {busy ? "Saving" : "Save the answer"}
        </button>
        <button type="button" className="plain" onClick={onCancel}>
          Cancel
        </button>
      </p>
    </form>
  );
}

function Tell({ need, missing, act }: { need: Need; missing: string[]; act: BidActions }) {
  const [text, setText] = useState("");
  async function send(e: FormEvent) {
    e.preventDefault();
    await act.tell(need.id, text);
  }
  return (
    <form className="questions" onSubmit={send}>
      <h3>{missing.length ? "What only you can answer" : "Add a fact"}</h3>
      {missing.length ? (
        <ul className="asks">
          {missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
      <label>
        <span>Write the facts in your own words. They are kept as proof for every later answer.</span>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
      </label>
      <button type="submit" className="go small" disabled={text.trim().length < 3}>
        Keep this and write it again
      </button>
    </form>
  );
}

function Detail({ bid, need, busy, act, demo }: { bid: Bid; need: Need; busy: boolean; act: BidActions; demo: boolean }) {
  const a = bid.answers[need.id];
  const [editing, setEditing] = useState(false);
  const [telling, setTelling] = useState(false);
  const missing = a && a.edited === undefined ? a.sentences.filter((s) => s.state === "missing").map((s) => s.text) : [];
  const drafted = !!a && a.edited === undefined && a.sentences.some((s) => s.state !== "missing");
  const text = textOf(a);
  const stand = standing(need, a);
  const spare = a && !a.sentences.length ? a.sources : [];
  return (
    <div className="need-detail">
      <h3>{need.need}</h3>
      {need.quote && need.quote !== need.need ? <blockquote>{need.quote}</blockquote> : null}
      <p className="muted">
        {where(need)}
        {need.limit ? `. At most ${need.limit} words` : ""}
      </p>
      {busy ? (
        <Waiting what="Looking through your proof and writing" />
      ) : writes(need) ? (
        editing ? (
          <Editor need={need} start={text} onCancel={() => setEditing(false)} onSave={(t) => act.edit(need.id, t).then(() => setEditing(false))} />
        ) : (
          <>
            {drafted ? <Trace key={a.at} answer={a} /> : text ? <div className="own-text">{text.split(/\n+/).map((t, i) => <p key={i}>{t}</p>)}</div> : null}
            {drafted && a.score !== undefined ? <p className="strict">{verdict(a.score)}.</p> : null}
            {spare.length ? (
              <>
                <h4>Your closest proof</h4>
                <ul className="proofs">
                  {spare.map((p) => (
                    <li key={p.id}>
                      <span className="proof-no">{p.id}</span>
                      <div>
                        <strong>{p.title}</strong>
                        <p>{p.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <p className="actions">
              {text ? (
                <button type="button" className="go small" onClick={() => act.done(need.id, !a?.done)}>
                  {a?.done ? "Open it again" : "Mark as ready"}
                </button>
              ) : !bid.later && !demo ? (
                <button type="button" className="go small" onClick={() => act.write(need.id)}>
                  Draft an answer
                </button>
              ) : null}
              <button type="button" className="keep" onClick={() => setEditing(true)}>
                {text ? "Edit the text" : "Write it yourself"}
              </button>
              {a && !bid.later && !demo ? (
                <button type="button" className="plain" onClick={() => act.write(need.id)}>
                  {a.edited !== undefined ? "Draft it again from proof" : "Write it again"}
                </button>
              ) : null}
              {!text && bid.later && !a && !demo ? (
                <button type="button" className="plain" onClick={() => act.write(need.id)}>
                  Show my closest proof
                </button>
              ) : null}
            </p>
            {bid.later && !text ? <p className="muted">Drafting opens again at {resetTime()}. Writing it yourself works now.</p> : null}
            {(missing.length || telling) && !a?.done ? (
              <Tell need={need} missing={missing} act={act} />
            ) : a && !a.done && !demo ? (
              <button type="button" className="plain tell" onClick={() => setTelling(true)}>
                Add a fact about your company
              </button>
            ) : null}
          </>
        )
      ) : (
        <>
          <p className="by-hand">{need.kind === "form" ? "This is a paper to complete by hand. Tick it off once it is filled in and signed." : "Keep to this when you put the bid together. Tick it off once you have checked it."}</p>
          <p className="actions">
            <button type="button" className="go small" onClick={() => act.done(need.id, !a?.done)}>
              {a?.done ? "Open it again" : "Tick it off"}
            </button>
          </p>
        </>
      )}
      <p className="need-foot">
        <span>{STANDS[stand]}</span>
        {demo ? null : (
          <button type="button" className="plain small" onClick={() => act.drop(need.id)}>
            Remove this demand
          </button>
        )}
      </p>
    </div>
  );
}

function Rest({ list, act }: { list: Loose[]; act: BidActions }) {
  const [gone, setGone] = useState<string[]>([]);
  const left = list.filter((l) => !gone.includes(l.text));
  if (!left.length) return null;
  return (
    <details className="editor rest">
      <summary>{left.length === 1 ? "One other sentence says must" : `${left.length} other sentences say must`}</summary>
      <p className="muted">These came from a second pass over every page, so that nothing slips past. Most are routine. Add the ones that matter to your list.</p>
      <ul>
        {left.slice(0, 60).map((l) => (
          <li key={l.text}>
            <p>{l.text}</p>
            <p className="muted">
              {where(l)}{" "}
              <button
                type="button"
                className="plain small"
                onClick={() => {
                  setGone([...gone, l.text]);
                  act.add({ kind: l.kind, need: l.text, quote: l.text, doc: l.doc, page: l.page });
                }}
              >
                Add to the list
              </button>
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function BidView({ bid, busy, act, demo = false }: { bid: Bid; busy: number[]; act: BidActions; demo?: boolean }) {
  const ordered = useMemo(() => GROUPS.flatMap((g) => bid.needs.filter((n) => n.kind === g.kind)), [bid.needs]);
  const [picked, setPicked] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const need = ordered.find((n) => n.id === picked) ?? ordered.find((n) => writes(n) && !bid.answers[n.id]?.done) ?? ordered[0];
  const t = tally(bid);

  useEffect(() => {
    if (picked !== null && !bid.needs.some((n) => n.id === picked)) setPicked(null);
  }, [bid.needs, picked]);

  function pick(id: number) {
    setPicked(id);
    if (window.matchMedia("(max-width: 880px)").matches) requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "start" }));
  }

  return (
    <>
      <div className="climb">
        <p>
          <strong>
            {t.ready} of {t.of}
          </strong>{" "}
          ready to send{t.claims ? `, ${t.claims} ${t.claims === 1 ? "point needs" : "points need"} something from you` : ""}
        </p>
        <div className="climb-bar" role="img" aria-label={`${t.ready} ready, ${t.draft} drafted, ${t.open} waiting for you, ${t.none} not started`}>
          <i className="ready" style={{ flexGrow: t.ready }} />
          <i className="draft" style={{ flexGrow: t.draft }} />
          <i className="open" style={{ flexGrow: t.open }} />
          <i className="none" style={{ flexGrow: t.none }} />
        </div>
      </div>
      <div className="desk">
        <nav className="route" aria-label="What the buyer asks for">
          {GROUPS.map((g) => {
            const list = ordered.filter((n) => n.kind === g.kind);
            return list.length ? (
              <section key={g.kind}>
                <h2>{g.title}</h2>
                <p className="muted">{g.about}</p>
                <ul>
                  {list.map((n) => {
                    const s = standing(n, bid.answers[n.id]);
                    return (
                      <li key={n.id} className={`stand-${s}`}>
                        <button type="button" aria-current={n.id === need?.id ? "true" : undefined} onClick={() => pick(n.id)}>
                          <span className="quiet">{STANDS[s]}. </span>
                          {n.need}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null;
          })}
          {demo ? null : adding ? (
            <form
              className="add-need"
              onSubmit={(e) => {
                e.preventDefault();
                act.add({ kind: "answer", need: text }).then(() => {
                  setText("");
                  setAdding(false);
                });
              }}
            >
              <label>
                <span>What else does the buyer ask for?</span>
                <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={400} />
              </label>
              <button type="submit" className="go small" disabled={text.trim().length < 6}>
                Add to the list
              </button>
            </form>
          ) : (
            <button type="button" className="plain" onClick={() => setAdding(true)}>
              Add a demand yourself
            </button>
          )}
        </nav>
        <div ref={panel} className="desk-main">
          {need ? <Detail key={need.id} bid={bid} need={need} busy={busy.includes(need.id)} act={act} demo={demo} /> : null}
        </div>
      </div>
      {bid.criteria.length ? (
        <section className="scored">
          <h2>How the buyer scores bids</h2>
          <ul>
            {bid.criteria.map((c) => (
              <li key={c.name + c.quote}>
                <strong>{c.weight ?? ""}</strong>
                <div>
                  <p>{c.name}</p>
                  <p className="muted">{where(c)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Rest list={bid.loose} act={act} />
    </>
  );
}
