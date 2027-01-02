import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ApiError, api } from "../api";
import { SOURCES, countdown, day, euros, grade, heading, original, place } from "../format";
import { useLoad, useTitle } from "../hooks";
import { Awards } from "../parts/Awards";
import { Review } from "../parts/Review";
import { Blaze } from "../parts/Blaze";
import { Problem, Waiting } from "../parts/Shell";
import { remembered } from "../session";
import type { Brief, Item } from "../types";

function history(item: Item): string {
  if (!item.bids && item.smeRate === undefined)
    return "There are too few awards like this one on record to judge the competition.";
  const parts = [
    item.bids ? `they usually drew ${item.bids} ${item.bids === 1 ? "bid" : "bids"}` : "",
    item.smeRate !== undefined ? `small firms won ${item.smeRate}% of them` : ""
  ].filter(Boolean);
  return `Looking at ${item.similar} similar contracts awarded in the past year, ${parts.join(" and ")}.`;
}

function Plain({ id, cached }: { id: number; cached: Brief | null }) {
  const [brief, setBrief] = useState<Brief | null>(cached);
  const [state, setState] = useState<"idle" | "writing" | "failed">(cached ? "idle" : "writing");
  const [why, setWhy] = useState("");
  useEffect(() => {
    if (cached) return;
    let live = true;
    api
      .brief(id)
      .then((r) => live && (setBrief(r.brief), setState("idle")))
      .catch((e: Error) => live && (setWhy(e.message), setState("failed")));
    return () => {
      live = false;
    };
  }, [id, cached]);
  if (state === "writing") return <Waiting what="Writing a short summary" />;
  if (!brief) return <p className="muted">{why || "The summary is not available right now."}</p>;
  return (
    <div className="brief">
      <p>{brief.what}</p>
      {brief.who ? <p>{brief.who}</p> : null}
      {brief.needs.length ? (
        <>
          <h3>What a bidder needs</h3>
          <ul>
            {brief.needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      ) : null}
      {brief.watch ? <p className="watch">{brief.watch}</p> : null}
      <p className="muted">Written by a small AI model from the notice text. Check the official notice before relying on it.</p>
    </div>
  );
}

function Keep({ notice }: { notice: number }) {
  const mine = remembered();
  const list = useLoad(() => (mine ? api.saved(mine.id) : Promise.resolve(null)), [mine?.id]);
  const [on, setOn] = useState<boolean | null>(null);
  if (!mine) return null;
  const saved = on ?? !!list.data?.items.some((i) => i.id === notice);
  return (
    <button
      type="button"
      className={`keep big${saved ? " kept" : ""}`}
      aria-pressed={saved}
      onClick={() => {
        setOn(!saved);
        api.save(mine.id, notice, !saved).catch(() => setOn(saved));
      }}
    >
      {saved ? "Saved" : "Save this notice"}
    </button>
  );
}

function StartBid({ notice, open }: { notice: number; open: boolean }) {
  const mine = remembered();
  const [, go] = useLocation();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  if (!mine)
    return (
      <Link className="go" href="/">
        Start this bid
      </Link>
    );
  return (
    <>
      <button
        type="button"
        className="go"
        disabled={busy || !open}
        onClick={() => {
          setBusy(true);
          setWhy("");
          api
            .openBid(mine.id, notice)
            .then((b) => go(`/bid/${b.id}`))
            .catch((e) => (setWhy(e instanceof ApiError ? e.message : "The bid could not be opened. Try again in a moment."), setBusy(false)));
        }}
      >
        {busy ? "Opening the bid" : open ? "Start this bid" : "This notice has closed"}
      </button>
      {why ? <span role="alert">{why}</span> : null}
    </>
  );
}

export function Notice({ id }: { id: number }) {
  const page = useLoad(() => api.notice(id), [id]);
  const item = page.data?.item;
  const needsTitle = item && !item.titleEn && item.lang !== "eng" ? item.id : 0;
  useEffect(() => {
    if (!needsTitle) return;
    api
      .titles([needsTitle])
      .then(({ titles }) => {
        const t = titles[needsTitle];
        if (t && page.data) page.set({ ...page.data, item: { ...page.data.item, titleEn: t } });
      })
      .catch(() => {});
  }, [needsTitle]);
  useTitle(item ? heading(item) : "Notice");
  if (page.loading && !page.data) return <section className="page"><Waiting what="Opening the notice" /></section>;
  if (!item) return <section className="page"><h1>Notice not found</h1><Problem message={page.error ?? "It may have closed and been removed."} /></section>;
  const time = countdown(item.deadline, item.until);
  const facts: [string, string][] = [
    ["Closes", item.deadline ? `${day(item.deadline)}${item.open ? `, ${time.figure} ${time.unit}`.replace("Today last day", "today") : ", closed"}` : item.until ? "The date is in the official notice" : "No closing date given"],
    ["Value", item.value ? [`About ${euros(item.value)}`, original(item)].filter(Boolean).join(", ") : "Not stated"],
    [item.kind === "grant" ? "Funder" : "Buyer", item.buyer],
    ["Place", place(item)],
    ["Type", [item.kind === "grant" ? "Grant" : "Tender", item.nature, item.procedure].filter(Boolean).join(", ")],
    ["Who can bid", item.access ?? ""],
    ["Category", item.label ?? ""],
    ["Published", day(item.published)],
    ["Source", SOURCES[item.source] ?? item.source]
  ];
  return (
    <article className="page notice">
      <header>
        <h1>{heading(item)}</h1>
        {item.titleEn ? <p className="original">Original title: {item.title}</p> : null}
        <p className="standing">
          <Blaze grade={grade(item)} label />
          <span>{history(item)}</span>
        </p>
        <p className="actions">
          <StartBid notice={item.id} open={item.open} />
          <a href={item.url} target="_blank" rel="noreferrer">
            Read the official notice
          </a>
          {item.docs ? (
            <a href={item.docs} target="_blank" rel="noreferrer">
              Tender documents
            </a>
          ) : null}
          <Keep notice={item.id} />
        </p>
      </header>
      <div className="split">
        <div>
          <section>
            <h2>Can we bid?</h2>
            <Review notice={item.id} open={item.open} />
          </section>
          <section>
            <h2>In plain English</h2>
            <Plain id={item.id} cached={page.data?.brief ?? null} />
          </section>
          {item.summary ? (
            <section>
              <h2>From the notice</h2>
              <p className="source-text">{item.summary}</p>
            </section>
          ) : null}
          {item.kind === "tender" ? (
            <section>
              <h2>Who won contracts like this</h2>
              <Awards id={item.id} />
            </section>
          ) : null}
        </div>
        <dl className="sheet">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      </div>
    </article>
  );
}
