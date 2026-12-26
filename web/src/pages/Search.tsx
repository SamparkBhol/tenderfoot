import { useState, type FormEvent } from "react";
import { useLocation, useSearch } from "wouter";
import { api } from "../api";
import { apiQuery, readFilters, writeFilters } from "../filters";
import { useEnglishTitles, useLoad, useTitle } from "../hooks";
import { BoardList } from "../parts/Board";
import { FilterBar } from "../parts/FilterBar";
import { Problem, Waiting } from "../parts/Shell";

export function Search() {
  useTitle("Search");
  const search = useSearch();
  const [, go] = useLocation();
  const filters = readFilters(search);
  const q = new URLSearchParams(search).get("q") ?? "";
  const [draft, setDraft] = useState(q);
  const extra: Record<string, string> = q ? { q } : {};
  const page = useLoad(() => api.search(apiQuery(filters, { ...extra, limit: "30" })), [search]);

  useEnglishTitles(page);
  function submit(e: FormEvent) {
    e.preventDefault();
    go(`/search?${writeFilters(filters, draft.trim() ? { q: draft.trim() } : {})}`);
  }

  return (
    <section className="page">
      <h1>Search open notices</h1>
      <form className="start wide" onSubmit={submit} role="search">
        <label>
          <span>What are you looking for?</span>
          <input type="search" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Satellite ground station software, in any language" />
        </label>
        <button type="submit" className="go">
          Search
        </button>
      </form>
      <FilterBar value={filters} onChange={(next) => go(`/search?${writeFilters(next, extra)}`, { replace: true })} />
      {page.loading ? <Waiting what="Searching" /> : null}
      {page.error ? <Problem message={page.error} onRetry={page.reload} /> : null}
      {page.data && !page.loading ? (
        <>
          <p className="count" aria-live="polite">
            {q
              ? `${page.data.total.toLocaleString("en")} open notices pass these filters. These are the closest to your search.`
              : `${page.data.total.toLocaleString("en")} open notices. The newest come first.`}
          </p>
          {page.data.items.length ? <BoardList items={page.data.items} /> : <p className="empty">Nothing matches these filters right now.</p>}
        </>
      ) : null}
    </section>
  );
}
