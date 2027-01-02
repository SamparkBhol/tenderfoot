import { useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { ApiError, api } from "../api";
import { useLoad, useTitle } from "../hooks";
import { EXAMPLE } from "../example";
import { Contours, Signpost } from "../parts/Signpost";
import { Trace } from "../parts/Trace";
import { remember, remembered } from "../session";

const shown = EXAMPLE.needs[2];

export function Home() {
  useTitle("");
  const [, go] = useLocation();
  const status = useLoad(() => api.status(), []);
  const [byText, setByText] = useState(false);
  const [site, setSite] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = remembered();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { profile } = await api.createProfile(byText ? { text } : { url: site });
      remember(profile.id, profile.name);
      go(`/p/${profile.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again in a moment.");
      if (err instanceof ApiError && (err.status === 422 || err.status === 503)) setByText(true);
      setBusy(false);
    }
  }

  return (
    <>
      <section className="hero">
        <Contours />
        <div className="hero-copy">
          <h1>Win public contracts without a bid team</h1>
          <p className="lede">
            Paste your website. Tenderfoot finds the tenders that suit you {status.data ? `in ${status.data.countries} countries` : "around the world"}, tells you which ones you can win, then works through the documents with you until the bid is ready to send. Free, with no account.
          </p>
          <form className="start" onSubmit={submit}>
            {byText ? (
              <label>
                <span>What does your company do?</span>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} minLength={30} maxLength={700} required placeholder="Two or three sentences is enough. Say what you sell and who buys it." />
              </label>
            ) : (
              <label>
                <span>Your company website</span>
                <input type="text" inputMode="url" autoComplete="url" value={site} onChange={(e) => setSite(e.target.value)} required placeholder="yourcompany.com" />
              </label>
            )}
            <button type="submit" className="go" disabled={busy}>
              {busy ? (byText ? "Reading your description" : "Reading your website") : "Show my matches"}
            </button>
          </form>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <p className="switch">
            <button type="button" className="plain" onClick={() => setByText(!byText)}>
              {byText ? "Use a website address instead" : "Describe your company instead"}
            </button>
            {mine ? <Link href={`/p/${mine.id}`}>Back to the matches for {mine.name}</Link> : null}
          </p>
        </div>
        <Signpost status={status.data} />
      </section>

      <section className="showcase">
        <div>
          <h2>Every claim points to its proof</h2>
          <p>
            Answers are written only from what your company can show. Press a number to see where a sentence comes from. Anything without proof is marked before the buyer sees it.
          </p>
          <p>
            <Link href="/example">Walk through the whole example bid</Link>
          </p>
        </div>
        <figure>
          <p className="asked">{shown.need}</p>
          <Trace answer={EXAMPLE.answers[3]} />
          <figcaption>A made up company answering a made up council.</figcaption>
        </figure>
      </section>

      <section className="steps">
        <h2>From the first look to the finished bid</h2>
        <ol>
          <li>
            <h3>Find</h3>
            <p>The closest notices are read one by one and the wrong ones are thrown out. New ones are checked every night, and if nothing fits, it says so.</p>
          </li>
          <li>
            <h3>Decide</h3>
            <p>See how many firms usually bid, who won before and what is missing on your side, with a plain answer on whether it is worth your time.</p>
          </li>
          <li>
            <h3>Write</h3>
            <p>Drop in the tender documents. Every demand is listed with its page, answers are drafted from your own proof, and you leave with a Word file.</p>
          </li>
        </ol>
      </section>
    </>
  );
}
