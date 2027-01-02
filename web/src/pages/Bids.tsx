import { Link } from "wouter";
import { api } from "../api";
import { countdown } from "../format";
import { useLoad, useTitle } from "../hooks";
import { Problem, Waiting } from "../parts/Shell";

export function Bids({ id }: { id: string }) {
  const page = useLoad(() => api.bids(id), [id]);
  useTitle("Your bids");
  const list = page.data?.bids ?? [];
  return (
    <section className="page">
      <h1>{page.data ? `Bids by ${page.data.profile.name}` : "Your bids"}</h1>
      {page.loading && !page.data ? <Waiting what="Opening your bids" /> : null}
      {page.error ? <Problem message={page.error} onRetry={page.reload} /> : null}
      {page.data && !list.length ? (
        <p className="empty">
          No bids yet. Open one of <Link href={`/p/${id}`}>your matches</Link> and choose Start this bid, or look at <Link href="/example">a finished example</Link>.
        </p>
      ) : null}
      <ul className="boards">
        {list.map((b) => {
          const t = countdown(b.deadline);
          return (
            <li key={b.id} className="board bid-row">
              <div>
                <h3>
                  <Link href={`/bid/${b.id}`}>{b.title}</Link>
                </h3>
                <p className="where">
                  <em>{b.buyer}</em>
                  <span>{b.needs ? `${b.ready} of ${b.needs} ready` : "Documents not read yet"}</span>
                </p>
              </div>
              <div className="board-time">
                <strong>{t.figure}</strong>
                <span>{t.unit}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
