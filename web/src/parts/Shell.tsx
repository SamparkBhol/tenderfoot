import type { ReactNode } from "react";
import { Link } from "wouter";
import { remembered } from "../session";

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 2 30 16 16 30 2 16Z" />
    </svg>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const mine = remembered();
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <Link href="/" className="brand">
          <Mark />
          <span>Tenderfoot</span>
        </Link>
        <nav aria-label="Main">
          {mine ? <Link href={`/p/${mine.id}`}>My matches</Link> : null}
          {mine ? <Link href={`/p/${mine.id}/bids`}>My bids</Link> : <Link href="/example">Example bid</Link>}
          {mine ? <Link href={`/p/${mine.id}/direction`}>Direction</Link> : null}
          {mine ? <Link href={`/p/${mine.id}/saved`}>Saved</Link> : null}
          <Link href="/search">Search</Link>
          <Link href="/how">How it works</Link>
        </nav>
      </header>
      <main id="main">{children}</main>
      <footer className="foot">
        <p>
          Notices come from official public sources in Europe, the Americas, Asia, Australia, Africa and from development banks. Always read the official documents before you bid.
        </p>
        <p>
          <Link href="/how">Sources and method</Link>
        </p>
      </footer>
    </>
  );
}

export function Waiting({ what }: { what: string }) {
  return (
    <p className="waiting" role="status">
      {what}
    </p>
  );
}

export function Problem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="problem" role="alert">
      <p>{message}</p>
      {onRetry ? (
        <button type="button" className="plain" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
