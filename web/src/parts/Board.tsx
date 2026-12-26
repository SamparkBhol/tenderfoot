import { Link } from "wouter";
import { countdown, euros, grade, heading, place, reasonText } from "../format";
import type { Item } from "../types";
import { Blaze } from "./Blaze";

interface Props {
  item: Item;
  onSave?: (item: Item) => void;
}

export function Board({ item, onSave }: Props) {
  const time = countdown(item.deadline);
  const facts = [
    item.value ? `About ${euros(item.value)}` : "",
    ...(item.reasons ?? []).map((r) => reasonText(r, item.kind)),
    !item.reasons && item.bids ? `Usually ${item.bids} bidders` : "",
    !item.reasons && item.sme ? (item.kind === "grant" ? "Small businesses can apply" : "Marked suitable for small firms") : ""
  ].filter(Boolean);
  return (
    <li className="board">
      <Blaze grade={grade(item)} />
      <div className="board-text">
        <h3>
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
        <button type="button" className={`keep${item.saved ? " kept" : ""}`} aria-pressed={!!item.saved} onClick={() => onSave(item)}>
          {item.saved ? "Saved" : "Save"}
        </button>
      ) : null}
    </li>
  );
}

export function BoardList({ items, onSave }: { items: Item[]; onSave?: (item: Item) => void }) {
  return (
    <ol className="boards">
      {items.map((item) => (
        <Board key={item.id} item={item} onSave={onSave} />
      ))}
    </ol>
  );
}
