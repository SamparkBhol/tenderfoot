import { Link } from "wouter";
import { api } from "../api";
import { country, euros } from "../format";
import { useLoad, useTitle } from "../hooks";
import { Problem, Waiting } from "../parts/Shell";
import type { Named } from "../types";

function Names({ rows, verb }: { rows: Named[]; verb: string }) {
  if (!rows.length) return <p className="muted">No name comes up more than once.</p>;
  return (
    <ul className="names">
      {rows.map((r) => (
        <li key={r.name + r.country}>
          <a href={r.url} target="_blank" rel="noreferrer">
            {r.name}
          </a>
          <span>
            {country(r.country)}, {verb} {r.count}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Direction({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad(() => api.direction(id), [id]);
  useTitle("Where you could win work");
  const most = Math.max(1, ...(data?.markets.map((m) => m.awards) ?? [1]));
  return (
    <section className="page">
      <h1>Where {data?.profile.name ?? "you"} could win work</h1>
      {loading && !data ? <Waiting what="Going through past contracts" /> : null}
      {error ? <Problem message={error} onRetry={reload} /> : null}
      {data && data.basis < 12 ? (
        <p className="empty">
          There are too few past contracts like your matches to point anywhere yet. <Link href={`/p/${id}`}>Go back to your matches</Link>
        </p>
      ) : null}
      {data && data.basis >= 12 ? (
        <>
          <p className="lede">
            Worked out from {data.basis.toLocaleString("en")} contracts awarded in the past year that resemble your {data.from} best open matches.
            {data.value ? ` A typical one was worth ${euros(data.value)}` : ""}
            {data.value && data.bids ? ` and drew ${data.bids} ${data.bids === 1 ? "bid" : "bids"}.` : data.value ? "." : ""}
          </p>
          <h2 className="group">Countries that buy this most</h2>
          <div className="scroll">
            <table className="markets">
              <thead>
                <tr>
                  <th scope="col">Country</th>
                  <th scope="col">Contracts awarded</th>
                  <th scope="col">Typical value</th>
                  <th scope="col">Usual bids</th>
                  <th scope="col">Won by small firms</th>
                  <th scope="col">Your open matches</th>
                </tr>
              </thead>
              <tbody>
                {data.markets.map((m) => (
                  <tr key={m.country}>
                    <th scope="row">{country(m.country)}</th>
                    <td>
                      <span className="bar" style={{ width: `${Math.max(4, (m.awards / most) * 120)}px` }} aria-hidden="true" />
                      {m.awards}
                    </td>
                    <td>{m.value ? euros(m.value) : "Not known"}</td>
                    <td>{m.bids ?? "Not known"}</td>
                    <td>{m.smallShare !== undefined ? `${m.smallShare}%` : "Not known"}</td>
                    <td>{m.open || "None"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pair">
            <section>
              <h2>Buyers who came back for more</h2>
              <Names rows={data.buyers} verb="bought" />
            </section>
            <section>
              <h2>Firms that keep winning</h2>
              <p className="muted">Your competitors here, and possible partners.</p>
              <Names rows={data.winners} verb="won" />
            </section>
          </div>
          <p className="muted">Names come from EU award notices. The links open one example each.</p>
        </>
      ) : null}
    </section>
  );
}
