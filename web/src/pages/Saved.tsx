import { Link } from "wouter";
import { api } from "../api";
import { useEnglishTitles, useLoad, useTitle } from "../hooks";
import { BoardList } from "../parts/Board";
import { Problem, Waiting } from "../parts/Shell";
import type { Item } from "../types";

export function Saved({ id }: { id: string }) {
  useTitle("Saved");
  const page = useLoad(() => api.saved(id), [id]);

  useEnglishTitles(page);
  async function remove(item: Item) {
    if (!page.data) return;
    page.set({ ...page.data, items: page.data.items.filter((i) => i.id !== item.id) });
    await api.save(id, item.id, false).catch(() => page.reload());
  }

  return (
    <section className="page">
      <h1>Saved notices</h1>
      {page.loading && !page.data ? <Waiting what="Fetching your saved notices" /> : null}
      {page.error ? <Problem message={page.error} onRetry={page.reload} /> : null}
      {page.data?.items.length ? (
        <>
          <p className="count">
            <a href={`/feeds/${id}/deadlines.ics`}>Add these deadlines to your calendar</a>
          </p>
          <BoardList items={page.data.items} onSave={remove} />
        </>
      ) : null}
      {page.data && !page.data.items.length ? (
        <p className="empty">
          Nothing saved yet. Save a notice from <Link href={`/p/${id}`}>your matches</Link> and its deadline shows up here.
        </p>
      ) : null}
    </section>
  );
}
