import { useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { ApiError, api } from "../api";
import { useLoad, useTitle } from "../hooks";
import { Blaze } from "../parts/Blaze";
import { Contours, Signpost } from "../parts/Signpost";
import { remember, remembered } from "../session";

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
          <h1>Find the public contracts and grants your company can win</h1>
          <p className="lede">
            Paste your website. Tenderfoot reads the open tenders and grants {status.data ? `from ${status.data.countries} countries` : "from around the world"}, judges each close one against what you sell, and shows only those worth your time. It is free and needs no account.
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

      <section className="steps">
        <h2>How it works</h2>
        <ol>
          <li>
            <h3>Tell it what you do</h3>
            <p>Paste your website or write a few sentences. Nothing else is needed.</p>
          </li>
          <li>
            <h3>See only what fits</h3>
            <p>The closest notices are read one by one and the wrong ones are thrown out. If nothing fits, it says so.</p>
          </li>
          <li>
            <h3>Check if you can bid</h3>
            <p>A review goes through the official notice, quotes what the buyer asks for, tells you what is missing and plans the days to the deadline.</p>
          </li>
        </ol>
      </section>

      <section className="legend">
        <h2>What the trail markers mean</h2>
        <p>Each notice carries a marker. It is worked out from contracts like it that were awarded in the past year.</p>
        <ul>
          <li>
            <Blaze grade="few" label />
            <p>Similar contracts drew one or two bids.</p>
          </li>
          <li>
            <Blaze grade="typical" label />
            <p>Three to five bids is normal.</p>
          </li>
          <li>
            <Blaze grade="crowded" label />
            <p>Six or more bidders usually turn up.</p>
          </li>
          <li>
            <Blaze grade="unknown" label />
            <p>Too few similar awards to say, which is common for grants.</p>
          </li>
        </ul>
      </section>
    </>
  );
}
