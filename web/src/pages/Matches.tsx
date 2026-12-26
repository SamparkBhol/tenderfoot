import { useState, type FormEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { api } from "../api";
import { apiQuery, readFilters, writeFilters } from "../filters";
import { useEnglishTitles, useLoad, useTitle } from "../hooks";
import { BoardList } from "../parts/Board";
import { FilterBar } from "../parts/FilterBar";
import { Problem, Waiting } from "../parts/Shell";
import { forget, remember } from "../session";
import type { Item, Profile } from "../types";

function Editor({ profile, onSaved }: { profile: Profile; onSaved: () => void }) {
  const [summary, setSummary] = useState(profile.summary);
  const [offers, setOffers] = useState(profile.offers.join("\n"));
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");

  async function save(e: FormEvent) {
    e.preventDefault();
    setState("saving");
    try {
      await api.updateProfile(profile.id, { summary, offers: offers.split("\n").map((s) => s.trim()).filter(Boolean) });
      setState("idle");
      onSaved();
    } catch {
      setState("failed");
    }
  }

  return (
    <details className="editor">
      <summary>Change what Tenderfoot knows about you</summary>
      <form onSubmit={save}>
        <label>
          <span>What you do</span>
          <textarea rows={4} value={summary} maxLength={700} onChange={(e) => setSummary(e.target.value)} required />
        </label>
        <label>
          <span>What a public buyer could purchase from you, one per line</span>
          <textarea rows={6} value={offers} onChange={(e) => setOffers(e.target.value)} />
        </label>
        <button type="submit" className="go small" disabled={state === "saving"}>
          {state === "saving" ? "Saving" : "Save and rank again"}
        </button>
        {state === "failed" ? <p className="form-error">That did not save. Try again.</p> : null}
      </form>
    </details>
  );
}

export function Matches({ id }: { id: string }) {
  const search = useSearch();
  const [, go] = useLocation();
  const filters = readFilters(search);
  const [limit, setLimit] = useState(20);
  const page = useLoad(() => api.matches(id, apiQuery(filters, { limit: String(limit) })), [id, search, limit]);
  useEnglishTitles(page);
  const profile = page.data?.profile;
  useTitle(profile?.name ?? "Matches");
  if (profile) remember(profile.id, profile.name);

  async function toggle(item: Item) {
    if (!page.data) return;
    const on = !item.saved;
    page.set({ ...page.data, items: page.data.items.map((i) => (i.id === item.id ? { ...i, saved: on } : i)) });
    await api.save(id, item.id, on).catch(() => page.reload());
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

  return (
    <section className="page">
      {profile ? (
        <header className="who">
          <h1>{profile.name}</h1>
          <p className="lede">{profile.summary}</p>
          <Editor key={profile.summary + profile.offers.join()} profile={profile} onSaved={page.reload} />
        </header>
      ) : null}
      <FilterBar value={filters} onChange={(next) => go(`/p/${id}?${writeFilters(next)}`, { replace: true })} />
      {page.loading && !page.data ? <Waiting what="Ranking open notices against your work" /> : null}
      {page.data ? (
        <>
          <p className="count" aria-live="polite">
            {page.data.total.toLocaleString("en")} open notices pass these filters. These are the {page.data.items.length} that fit you best.
          </p>
          {page.data.items.length ? (
            <BoardList items={page.data.items} onSave={toggle} />
          ) : (
            <p className="empty">Nothing matches these filters right now. Loosen one of them to see more.</p>
          )}
          {page.data.items.length >= limit && limit < 50 ? (
            <button type="button" className="plain more" onClick={() => setLimit(50)}>
              Show more matches
            </button>
          ) : null}
          <aside className="keep-up">
            <h2>Keep up without coming back</h2>
            <p>
              <a href={`/feeds/${id}/deadlines.ics`}>Calendar of your saved deadlines</a>
              <a href={`/feeds/${id}/matches.xml`}>Feed of new matches</a>
            </p>
            <p className="muted">Anyone with the address of this page can open and change this profile, so share it only with your team.</p>
          </aside>
        </>
      ) : null}
    </section>
  );
}
