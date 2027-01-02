import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { ApiError, api } from "../api";
import { country, day } from "../format";
import { remembered } from "../session";
import type { Facts, Requirement, Run } from "../types";

const MARK: Record<Requirement["status"], string> = { met: "You meet this", not_met: "You miss this", unknown: "Open question" };

function Mark({ status }: { status: Requirement["status"] }) {
  return (
    <span className={`mark-status ${status}`}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        {status === "met" ? <path d="M4 11l4 4 8-10" /> : status === "not_met" ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M7 7.5a3 3 0 1 1 4.2 2.7c-.8.4-1.2 1-1.2 2M10 15.5v.1" />}
      </svg>
      {MARK[status]}
    </span>
  );
}

function Questions({ run, onAnswered }: { run: Run; onAnswered: (facts: Facts) => Promise<void> }) {
  const [answers, setAnswers] = useState<Facts>({});
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await onAnswered(answers).finally(() => setBusy(false));
  }
  return (
    <form className="questions" onSubmit={send}>
      <h3>{run.questions.length === 1 ? "One question for you" : `${run.questions.length} questions for you`}</h3>
      {run.questions.map((q) => (
        <label key={q.fact}>
          <span>{q.ask}</span>
          <input type="text" maxLength={400} value={answers[q.fact] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.fact]: e.target.value })} />
        </label>
      ))}
      <button type="submit" className="go small" disabled={busy || !Object.values(answers).some((a) => a?.trim())}>
        {busy ? "Saving" : "Answer and review again"}
      </button>
    </form>
  );
}

function Result({ run, profile, notice, onRun }: { run: Run; profile: string; notice: number; onRun: (r: Run) => void }) {
  const [writing, setWriting] = useState(false);
  const [why, setWhy] = useState("");
  const real = run.requirements.filter((r) => !r.form);
  const forms = run.requirements.filter((r) => r.form);

  async function answered(facts: Facts) {
    setWhy("");
    try {
      await api.updateProfile(profile, { facts });
      onRun(await api.startReview(profile, notice));
    } catch (e) {
      setWhy(e instanceof ApiError ? e.message : "That did not work. Try again in a moment.");
    }
  }

  async function write() {
    setWriting(true);
    setWhy("");
    try {
      onRun(await api.outline(profile, notice));
    } catch (e) {
      setWhy(e instanceof ApiError ? e.message : "The outline could not be written. Try again in a moment.");
    }
    setWriting(false);
  }

  return (
    <div className="review">
      <p className={`call call-${run.call}`}>{run.headline}</p>
      {run.reason ? <p>{run.reason}</p> : null}
      {run.risks.length ? (
        <ul className="risks">
          {run.risks.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {real.length ? (
        <>
          <h3>What the buyer asks for</h3>
          <ul className="needs">
            {real.map((r) => (
              <li key={r.need}>
                <Mark status={r.status} />
                <div>
                  <p className="need">{r.need}</p>
                  <p className="muted">{r.why}</p>
                  <blockquote>{r.quote}</blockquote>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {run.questions.length ? <Questions run={run} onAnswered={answered} /> : null}
      {forms.length ? (
        <>
          <h3>Paperwork to prepare</h3>
          <ul className="forms">
            {forms.map((r) => (
              <li key={r.need}>{r.need}</li>
            ))}
          </ul>
        </>
      ) : null}
      {run.partners.length ? (
        <>
          <h3>Firms that won similar contracts</h3>
          <p className="muted">Possible partners, or the competition.</p>
          <ul className="names">
            {run.partners.map((p) => (
              <li key={p.name}>
                <a href={p.url} target="_blank" rel="noreferrer">
                  {p.name}
                </a>
                <span>{[country(p.country), p.size ? `${p.size} firm` : ""].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {run.plan.length ? (
        <>
          <h3>A plan from today to the deadline</h3>
          <ol className="plan">
            {run.plan.map((t) => (
              <li key={t.date + t.what}>
                <time dateTime={t.date}>{day(t.date)}</time>
                <span>{t.what}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <p className="actions">
        {run.docsUrl ? (
          <a href={run.docsUrl} target="_blank" rel="noreferrer">
            Tender documents
          </a>
        ) : null}
        {run.submitUrl && run.submitUrl !== run.docsUrl ? (
          <a href={run.submitUrl} target="_blank" rel="noreferrer">
            Where bids are sent
          </a>
        ) : null}
      </p>
      {run.outline?.length ? (
        <>
          <h3>An outline to start writing from</h3>
          {run.outline.map((o) => (
            <div key={o.heading} className="outline">
              <h4>{o.heading}</h4>
              <ul>
                {o.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ))}
        </>
      ) : (
        <button type="button" className="keep" onClick={write} disabled={writing}>
          {writing ? "Writing the outline" : "Write me an outline"}
        </button>
      )}
      {why ? (
        <p className="form-error" role="alert">
          {why}
        </p>
      ) : null}
      <p className="muted">
        {run.official ? "Based on the full official notice." : "Based on the notice summary, because the full notice could not be read here."} Every requirement is quoted from it. The tender documents usually add more, so read them before you commit.
      </p>
    </div>
  );
}

export function Review({ notice, open }: { notice: number; open: boolean }) {
  const mine = remembered();
  const [run, setRun] = useState<Run | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!mine) return;
    let live = true;
    api
      .review(mine.id, notice)
      .then((r) => live && setRun(r.run))
      .catch(() => {})
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [mine?.id, notice]);

  useEffect(() => {
    if (!mine || run?.state !== "running") return;
    const t = setTimeout(() => {
      api
        .review(mine.id, notice)
        .then((r) => r.run && setRun(r.run))
        .catch(() => setRun({ ...run }));
    }, 1100);
    return () => clearTimeout(t);
  }, [run, mine?.id, notice]);

  if (!mine)
    return (
      <p>
        <Link href="/">Tell Tenderfoot what your company does</Link> and it can check this notice against it.
      </p>
    );
  if (!loaded) return null;

  async function start() {
    if (!mine) return;
    setError("");
    try {
      setRun(await api.startReview(mine.id, notice));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The review could not start. Try again in a moment.");
    }
  }

  if (run?.state === "running")
    return (
      <ol className="steps-live" aria-live="polite">
        {run.steps.map((s, i) => (
          <li key={s.at + s.text} className={i === run.steps.length - 1 ? "now" : ""}>
            {s.text}
          </li>
        ))}
        {!run.steps.length ? <li className="now">Starting</li> : null}
      </ol>
    );

  return (
    <>
      {run?.state === "done" ? <Result run={run} profile={mine.id} notice={notice} onRun={setRun} /> : null}
      {run?.state === "failed" ? <p className="problem">{run.error}</p> : null}
      {run?.state !== "done" ? (
        <>
          <p>
            A review reads the full official notice, lists what a bidder needs, checks each point against the facts you confirmed for {mine.name}, and plans the work up to the deadline. It takes about 15 seconds.
          </p>
          <p className="actions">
            <button type="button" className="go" onClick={start} disabled={!open}>
              Check if we can bid
            </button>
          </p>
        </>
      ) : (
        <p className="actions">
          <button type="button" className="plain" onClick={start}>
            Run the review again
          </button>
        </p>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
