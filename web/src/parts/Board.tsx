import { Link } from "wouter";
import { countdown, euros, grade, heading, place } from "../format";
import type { Item } from "../types";
import { Blaze } from "./Blaze";

interface Props {
  item: Item;
  onSave?: (item: Item) => void;
  onHide?: (item: Item) => void;
}

export function Board({ item, onSave, onHide }: Props) {
  const time = countdown(item.deadline, item.until);
  const facts = [
    item.value ? `About ${euros(item.value)}` : "",
    item.bids ? `Usually ${item.bids} ${item.bids === 1 ? "bidder" : "bidders"}` : "",
    item.smeRate !== undefined && item.similar >= 10 ? `Small firms won ${item.smeRate}% of similar ones` : "",
    item.access ?? ""
  ].filter(Boolean);
  return (
    <li className="board">
      <Blaze grade={grade(item)} />
      <div className="board-text">
        <h3>
          {item.fresh ? <span className="new">New</span> : null}
          <Link href={`/notice/${item.id}`}>{heading(item)}</Link>
        </h3>
        <p className="where">
          <em>{item.buyer}</em>
          {place(item) ? <span>{place(item)}</span> : null}
          <span className="tag">{item.kind === "grant" ? "Grant" : "Tender"}</span>
        </p>
        {item.label && !item.titleEn && item.lang !== "eng" ? <p className="about">{item.label}</p> : null}
        {facts.length ? (
          <ul className="facts">
            {facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className={`board-time${item.open ? "" : " closed"}`}>
        <strong>{time.figure}</strong>
        <span>{time.unit}</span>
      </div>
      {onSave ? (
        <div className="board-do">
          <button type="button" className={`keep${item.saved ? " kept" : ""}`} aria-pressed={!!item.saved} onClick={() => onSave(item)}>
            {item.saved ? "Saved" : "Save"}
          </button>
          {onHide ? (
            <button type="button" className="plain small" onClick={() => onHide(item)}>
              Not for us
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function BoardList({ items, onSave, onHide }: { items: Item[]; onSave?: (item: Item) => void; onHide?: (item: Item) => void }) {
  return (
    <ol className="boards">
      {items.map((item) => (
        <Board key={item.id} item={item} onSave={onSave} onHide={onHide} />
      ))}
    </ol>
  );
}
