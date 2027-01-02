import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { api } from "../api";
import { apiQuery, readFilters, writeFilters } from "../filters";
import { day, resetTime } from "../format";
import { useEnglishTitles, useLoad, useTitle } from "../hooks";
import { BoardList } from "../parts/Board";
import { FactsForm } from "../parts/Facts";
import { FilterBar } from "../parts/FilterBar";
import { Problem, Waiting } from "../parts/Shell";
import { forget, remember } from "../session";
import type { Item, Matches as Data, Profile, Progress } from "../types";

function Editor({ profile, onSaved }: { profile: Profile; onSaved: () => void }) {
  const [summary, setSummary] = useState(profile.summary);
  const [offers, setOffers] = useState(profile.offers.map((o) => o.what).join("\n"));
  const [not, setNot] = useState(profile.not.join("\n"));
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");
  const lines = (t: string) => t.split("\n").map((s) => s.trim()).filter(Boolean);

  async function save(e: FormEvent) {
    e.preventDefault();
    setState("saving");
    const kinds = new Map(profile.offers.map((o) => [o.what, o.kind]));
    try {
      await api.updateProfile(profile.id, { summary, offers: lines(offers).map((what) => ({ what, kind: kinds.get(what) ?? "service" })), not: lines(not) });
      setState("idle");
      onSaved();
    } catch {
      setState("failed");
    }
  }

  return (
    <form onSubmit={save}>
      <label>
        <span>What you do</span>
        <textarea rows={4} value={summary} maxLength={700} onChange={(e) => setSummary(e.target.value)} required />
      </label>
      <label>
        <span>What a public buyer could purchase from you, one per line</span>
        <textarea rows={6} value={offers} onChange={(e) => setOffers(e.target.value)} />
      </label>
      <label>
        <span>What you do not sell, one per line</span>
        <textarea rows={4} value={not} onChange={(e) => setNot(e.target.value)} />
      </label>
      <button type="submit" className="go small" disabled={state === "saving"}>
        {state === "saving" ? "Saving" : "Save and read the notices again"}
      </button>
      {state === "failed" ? <p className="form-error">That did not save. Try again.</p> : null}
    </form>
  );
}

function Reading({ progress }: { progress: Progress }) {
  if (progress.running)
    return (
      <div className="reading" role="status">
        <label>
          Reading the closest {progress.of} notices one by one. {progress.done} done.
          <progress max={progress.of || 1} value={progress.done} />
        </label>
      </div>
    );
  return null;
}

export function Matches({ id }: { id: string }) {
  const search = useSearch();
  const [, go] = useLocation();
  const filters = readFilters(search);
  const page = useLoad<Data>(() => api.matches(id, apiQuery(filters)), [id, search]);
  const profile = page.data?.profile;
  const running = !!page.data?.progress.running;
  useTitle(profile?.name ?? "Matches");
  useEnglishTitles(page, !running);
  useEffect(() => {
    if (profile) remember(profile.id, profile.name);
  }, [profile?.id, profile?.name]);
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(page.reload, 1400);
    return () => clearTimeout(t);
  }, [running, page.data]);

  async function toggle(item: Item) {
    if (!page.data) return;
    const on = !item.saved;
    const mark = (list: Item[]) => list.map((i) => (i.id === item.id ? { ...i, saved: on } : i));
    page.set({ ...page.data, items: mark(page.data.items), unread: mark(page.data.unread) });
    await api.save(id, item.id, on).catch(() => page.reload());
  }

  async function hide(item: Item) {
    if (!page.data) return;
    const drop = (list: Item[]) => list.filter((i) => i.id !== item.id);
    page.set({ ...page.data, items: drop(page.data.items), unread: drop(page.data.unread) });
    await api.hide(id, item.id, true).catch(() => page.reload());
  }

  async function watch(on: boolean) {
    if (!page.data) return;
    page.set({ ...page.data, profile: { ...page.data.profile, watch: on } });
    await api.updateProfile(id, { watch: on }).catch(() => page.reload());
  }

  if (page.error && !page.data) {
    forget();
    return (
      <section className="page">
        <h1>This profile is not here</h1>
        <Problem message={page.error} />
        <p>
          <Link href="/">Start again with your website</Link>
        </p>
      </section>
    );
  }

  const items = page.data?.items ?? [];
  const strong = items.filter((i) => i.strong);
  const maybe = items.filter((i) => !i.strong);

  return (
    <section className="page">
      {profile ? (
        <header className="who">
          <h1>{profile.name}</h1>
          <p className="lede">{profile.summary}</p>
          <p className="who-links">
            <Link href={`/p/${id}/direction`}>Where you could win work</Link>
            <Link href={`/p/${id}/saved`}>Saved notices</Link>
          </p>
          <details className="editor">
            <summary>Change what Tenderfoot knows about you</summary>
            <Editor key={profile.summary + profile.offers.length + profile.not.length} profile={profile} onSaved={page.reload} />
          </details>
          <details className="editor">
            <summary>Facts for the bid review</summary>
            <FactsForm key={JSON.stringify(profile.facts)} profile={profile} onSaved={page.reload} />
          </details>
        </header>
      ) : null}
      <FilterBar value={filters} onChange={(next) => go(`/p/${id}?${writeFilters(next)}`, { replace: true })} />
      {page.loading && !page.data ? <Waiting what="Looking through the open notices" /> : null}
      {page.data ? (
        <>
          <Reading progress={page.data.progress} />
          {page.data.changes.length ? (
            <section className="changes">
              <h2>Changed since you saved them</h2>
              <ul>
                {page.data.changes.map((c) => (
                  <li key={`${c.notice}-${c.at}`}>
                    <Link href={`/notice/${c.notice}`}>{c.title}</Link>
                    <p>
                      {c.what}. Noticed {day(new Date(c.at).toISOString().slice(0, 10))}.
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {strong.length ? (
            <section>
              <h2 className="group">Strong fits</h2>
              <BoardList items={strong} onSave={toggle} onHide={hide} />
            </section>
          ) : null}
          {maybe.length ? (
            <section>
              <h2 className="group">Worth a look</h2>
              <p className="muted">Part of the work matches, or the notice says too little to be sure.</p>
              <BoardList items={maybe} onSave={toggle} onHide={hide} />
            </section>
          ) : null}
          {page.data.unread.length ? (
            <section>
              <h2 className="group">Close, but not checked yet</h2>
              <p className="muted">These look nearest to your work. Tenderfoot reads each one properly at {resetTime()} and drops the ones that do not fit. Nothing for you to do.</p>
              <BoardList items={page.data.unread} onSave={toggle} onHide={hide} />
            </section>
          ) : null}
          {!items.length && !running && !page.data.progress.paused ? (
            <p className="empty">
              None of the {page.data.total.toLocaleString("en")} open notices here really fits what you sell, so there is nothing to show. That is normal for a narrow speciality. New notices are checked every night.
            </p>
          ) : null}
          <aside className="keep-up">
            <h2>Keep up without coming back</h2>
            <label className="tick">
              <input type="checkbox" checked={page.data.profile.watch} onChange={(e) => watch(e.target.checked)} />
              <span>Check new notices for us every night</span>
            </label>
            <p>
              <a href={`/feeds/${id}/matches.xml`}>Feed of new matches</a>
              <a href={`/feeds/${id}/deadlines.ics`}>Calendar of your saved deadlines</a>
            </p>
            <p className="muted">Anyone with the address of this page can open and change this profile, so share it only with your team.</p>
          </aside>
        </>
      ) : null}
    </section>
  );
}
