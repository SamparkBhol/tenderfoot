import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { Link, useLocation } from "wouter";
import { ApiError, api } from "../api";
import { standing, writes } from "../bid";
import { countdown, day, resetTime } from "../format";
import { useLoad, useTitle } from "../hooks";
import { BidView, type BidActions } from "../parts/BidView";
import { Problem, Waiting } from "../parts/Shell";
import type { Bid as BidType, Need, Proof } from "../types";

const said = (e: unknown, other = "That did not work. Try again in a moment.") => (e instanceof ApiError || (e instanceof Error && e.message.length < 200) ? (e as Error).message : other);
const CSS_TYPES = ".pdf,.docx,.xlsx,.zip,.txt,.csv,.md,.html";

function Drop({ busy, onFiles, label }: { busy: string; onFiles: (files: File[]) => void; label: string }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  function dropped(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (!busy) onFiles([...e.dataTransfer.files]);
  }
  return (
    <div className={`drop${over ? " over" : ""}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={dropped}>
      <p>{busy || label}</p>
      <button type="button" className="keep" disabled={!!busy} onClick={() => input.current?.click()}>
        Choose files
      </button>
      <input ref={input} type="file" multiple hidden accept={CSS_TYPES} onChange={(e) => (onFiles([...(e.target.files ?? [])]), (e.target.value = ""))} />
    </div>
  );
}

function Library({ profile, onError }: { profile: string; onError: (m: string) => void }) {
  const list = useLoad(() => api.proofs(profile), [profile]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const set = (r: { proofs: Proof[] }) => list.set(r);
  async function files(all: File[]) {
    try {
      const { readFile } = await import("../documents");
      for (const f of all) for (const p of await readFile(f, f.name, setBusy)) set(await api.addProof(profile, p.name, p.pages.map(([, t]) => t).join("\n")));
    } catch (e) {
      onError(said(e));
    }
    setBusy("");
  }
  return (
    <details className="editor library">
      <summary>Your proof{list.data ? `, ${list.data.proofs.length} ${list.data.proofs.length === 1 ? "item" : "items"}` : ""}</summary>
      <p className="muted">Answers are written only from what is kept here. Past bids, case studies, certificates and policies work best.</p>
      <ul className="papers">
        {(list.data?.proofs ?? []).map((p) => (
          <li key={p.title}>
            <span>{p.title}</span>
            <button type="button" className="plain small" onClick={() => api.dropProof(profile, p.title).then(set).catch((e) => onError(said(e)))}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <Drop busy={busy} onFiles={files} label="Drop past bids, case studies or certificates here" />
      <form
        className="writing"
        onSubmit={(e) => {
          e.preventDefault();
          api
            .addProof(profile, `Note, ${note.trim().split(/\s+/).slice(0, 6).join(" ")}`, note)
            .then((r) => (set(r), setNote("")))
            .catch((err) => onError(said(err)));
        }}
      >
        <label>
          <span>Or write down a fact, a project or a result</span>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={8000} />
        </label>
        <button type="submit" className="keep" disabled={note.trim().length < 10}>
          Keep as proof
        </button>
      </form>
    </details>
  );
}

export function Bid({ id }: { id: string }) {
  const page = useLoad(() => api.bid(id), [id]);
  const bid = page.data;
  const owner = useLoad(() => (bid ? api.profile(bid.profile) : Promise.resolve(null)), [bid?.profile]);
  const item = useLoad(() => (bid ? api.notice(bid.notice).catch(() => null) : Promise.resolve(null)), [bid?.notice]);
  const [, go] = useLocation();
  const [reading, setReading] = useState("");
  const [busy, setBusy] = useState<number[]>([]);
  const [run, setRun] = useState<{ at: number; of: number } | null>(null);
  const [error, setError] = useState("");
  const stop = useRef(false);
  const latest = useRef<BidType | null>(null);
  latest.current = bid;
  useTitle(bid ? `Bid for ${bid.title}` : "Bid");

  const set = useCallback((b: BidType) => page.set({ ...b, later: b.later ?? latest.current?.later }), []);

  useEffect(() => {
    if (bid?.state !== "reading") return;
    const t = setTimeout(() => api.bid(id).then(page.set).catch(() => page.set({ ...bid })), 1600);
    return () => clearTimeout(t);
  }, [bid, id]);

  useEffect(
    () => () => {
      stop.current = true;
    },
    []
  );

  if (page.loading && !bid) return <section className="page"><Waiting what="Opening the bid" /></section>;
  if (!bid) return <section className="page"><h1>That bid is not here</h1><Problem message={page.error ?? "It may have been removed."} /></section>;

  const attempt = (work: Promise<BidType>) => {
    setError("");
    return work.then(set).catch((e) => setError(said(e)));
  };

  async function write(need: number): Promise<BidType | null> {
    setBusy((b) => [...b, need]);
    setError("");
    try {
      const next = await api.write(id, need);
      set(next);
      return next;
    } catch (e) {
      setError(said(e));
      return null;
    } finally {
      setBusy((b) => b.filter((x) => x !== need));
    }
  }

  const act: BidActions = {
    write: async (need) => void (await write(need)),
    edit: (need, text) => attempt(api.setAnswer(id, need, { edited: text })),
    done: (need, on) => attempt(api.setAnswer(id, need, { done: on })),
    add: (need: Partial<Need>) => attempt(api.addNeed(id, need)),
    drop: (need) => attempt(api.dropNeed(id, need)),
    tell: async (need, text) => {
      const what = bid.needs.find((n) => n.id === need)?.need ?? "";
      try {
        await api.addProof(bid.profile, `Your note on ${what}`.slice(0, 110), text);
        await write(need);
      } catch (e) {
        setError(said(e));
      }
    }
  };

  async function take(files: { file: Blob; name: string }[]) {
    setError("");
    try {
      const { readFile } = await import("../documents");
      for (const f of files)
        for (const p of await readFile(f.file, f.name, setReading)) {
          setReading(`Keeping ${p.name}`);
          set(await api.addDoc(id, p.name, p.pages));
        }
    } catch (e) {
      setError(said(e, "That file could not be read."));
    }
    setReading("");
  }

  async function draftAll() {
    const todo = bid!.needs.filter((n) => writes(n) && standing(n, bid!.answers[n.id]) === "none");
    stop.current = false;
    for (let i = 0; i < todo.length; i++) {
      if (stop.current) break;
      setRun({ at: i + 1, of: todo.length });
      const next = await write(todo[i].id);
      if (!next || next.later) break;
    }
    setRun(null);
  }

  async function files(check: boolean) {
    const { bidFile, checkFile, download } = await import("../word");
    const name = owner.data?.name ?? "Your company";
    download(check ? checkFile(bid!, name) : bidFile(bid!, name), `${check ? "Check list" : "Bid"} ${bid!.title}`);
  }

  const time = countdown(bid.deadline);
  const direct = item.data?.item.docs && (/\.pdf|Download\?/i.test(item.data.item.docs) ? item.data.item.docs : "");
  const onlyNotice = bid.docs.every((d) => d.name === "Official notice");
  const todo = bid.needs.filter((n) => writes(n) && standing(n, bid.answers[n.id]) === "none").length;
  const fresh = bid.state === "collecting" && bid.needs.length > 0;

  const papers = (
    <>
      <ul className="papers">
        {bid.docs.map((d) => (
          <li key={d.name}>
            <span>{d.name}</span>
            <span className="muted">{d.name === "Official notice" ? "Loaded for you" : `${d.pages} ${d.pages === 1 ? "page" : "pages"}`}</span>
            {d.name === "Official notice" ? null : (
              <button type="button" className="plain small" onClick={() => attempt(api.dropDoc(id, d.name))}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <Drop busy={reading} onFiles={(f) => take(f.map((file) => ({ file, name: file.name })))} label="Drop the tender documents here. PDF, Word, Excel or a zip of them" />
      <p className="actions">
        <button type="button" className="go" disabled={!!reading} onClick={() => attempt(api.readBid(id))}>
          {bid.needs.length ? "Read everything again" : onlyNotice ? "Read the notice" : "Read the documents"}
        </button>
        {direct && onlyNotice ? (
          <button
            type="button"
            className="keep"
            disabled={!!reading}
            onClick={() => {
              setReading("Fetching the document from the buyer");
              api
                .noticeFile(id)
                .then((f) => take([f]))
                .catch((e) => (setReading(""), setError(said(e))));
            }}
          >
            Fetch the tender document
          </button>
        ) : item.data?.item.docs || item.data?.item.url ? (
          <a href={item.data.item.docs ?? item.data.item.url} target="_blank" rel="noreferrer">
            Find the documents on the buyer's site
          </a>
        ) : null}
      </p>
      <p className="muted">Files are opened in your browser. Only their text is kept, and removing the bid deletes it.</p>
    </>
  );

  return (
    <article className="page bid">
      <header>
        <h1>{bid.title}</h1>
        <p className="where">
          <em>{bid.buyer}</em>
          {bid.deadline ? <span>{`Closes ${day(bid.deadline)}, ${time.figure} ${time.unit}`}</span> : null}
          <Link href={`/notice/${bid.notice}`}>Open the notice</Link>
          <Link href={`/p/${bid.profile}/bids`}>All bids</Link>
        </p>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {bid.state === "reading" ? (
        <ol className="steps-live" aria-live="polite">
          {bid.steps.map((s, i) => (
            <li key={s.at + s.text} className={i === bid.steps.length - 1 ? "now" : ""}>
              {s.text}
            </li>
          ))}
        </ol>
      ) : null}
      {!bid.needs.length && bid.state !== "reading" ? (
        <section className="papers-first">
          <h2>Start with the tender documents</h2>
          <p>{bid.state === "ready" ? (bid.quick ? `A quick look found no demands in here. A closer reading follows by itself after ${resetTime()}. Adding the rest of the tender documents helps too.` : "Nothing in these documents asks the bidder for anything. Add the rest of the tender documents.") : "The official notice is loaded. The full demands are usually in the documents behind it, so add those too if you have them."}</p>
          {papers}
        </section>
      ) : null}
      {bid.needs.length ? (
        <>
          <p className="actions bid-do">
            {run ? (
              <>
                <span role="status">
                  Drafting {run.at} of {run.of}
                </span>
                <button type="button" className="plain" onClick={() => (stop.current = true)}>
                  Stop after this one
                </button>
              </>
            ) : todo && !bid.later && bid.state !== "reading" ? (
              <button type="button" className="go" onClick={draftAll}>
                {todo === 1 ? "Draft the last answer" : `Draft ${todo} answers`}
              </button>
            ) : null}
            <button type="button" className="keep big" onClick={() => files(false)}>
              Download the bid
            </button>
            <button type="button" className="plain" onClick={() => files(true)}>
              Download the check list
            </button>
          </p>
          {bid.quick ? <p className="watch">This list was made quickly from the wording of the documents. A closer reading replaces it after {resetTime()}, and your own answers stay.</p> : null}
          {fresh ? <p className="watch">The documents changed. Read them again below to update the list.</p> : null}
          <BidView bid={bid} busy={busy} act={act} />
          <div className="bid-files">
            <details className="editor" open={fresh}>
              <summary>
                Documents, {bid.docs.length}
                {bid.close ? ` (${bid.parts} passages checked, ${bid.close} read closely)` : ""}
              </summary>
              {papers}
            </details>
            <Library profile={bid.profile} onError={setError} />
            <details className="editor">
              <summary>Remove this bid</summary>
              <p>The list, the answers and the text of the documents are deleted. This cannot be undone.</p>
              <p className="actions">
                <button type="button" className="keep" onClick={() => api.dropBid(id).then(() => go(`/p/${bid.profile}/bids`)).catch((e) => setError(said(e)))}>
                  Delete the bid
                </button>
              </p>
            </details>
          </div>
        </>
      ) : null}
    </article>
  );
}
