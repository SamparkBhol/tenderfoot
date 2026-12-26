import { api } from "../api";
import { country, day, euros } from "../format";
import { useLoad } from "../hooks";
import { Waiting } from "./Shell";

export function Awards({ id }: { id: number }) {
  const { data, loading, error } = useLoad(() => api.similar(id), [id]);
  if (loading) return <Waiting what="Looking up who won similar contracts" />;
  if (error || !data?.awards.length) return <p className="muted">No similar past awards are on record yet.</p>;
  return (
    <ul className="awards">
      {data.awards.map((a) => (
        <li key={a.pub}>
          <a href={a.url} target="_blank" rel="noreferrer">
            {a.title ?? `Award notice ${a.pub.replace("uk:", "")}`}
          </a>
          <p className="where">
            {a.buyer ? <em>{a.buyer}</em> : null}
            <span>{[country(a.country), day(a.date)].filter(Boolean).join(", ")}</span>
          </p>
          <ul className="facts">
            {a.winners?.length ? <li>Won by {a.winners.join(", ")}</li> : null}
            {a.value ? <li>{euros(a.value)}</li> : null}
            {a.bids ? <li>{a.bids === 1 ? "1 bid" : `${a.bids} bids`}</li> : null}
            {a.size ? <li>{a.size === "large" ? "Large winner" : `${a.size[0].toUpperCase()}${a.size.slice(1)} sized winner`}</li> : null}
          </ul>
        </li>
      ))}
    </ul>
  );
}
