import { Link } from "wouter";
import type { Status } from "../types";

const count = (n: number | undefined) => (n ? n.toLocaleString("en") : "…");

export function Signpost({ status }: { status: Status | null }) {
  const s = status?.bySource ?? {};
  const boards = [
    { to: "/search?region=eu", name: "EU tenders", n: s.ted },
    { to: "/search?region=uk", name: "UK tenders", n: status ? (s.fts ?? 0) + (s.cf ?? 0) : undefined },
    { to: "/search?region=us&kind=grant", name: "US grants", n: s.grants }
  ];
  return (
    <div className="signpost" aria-label="Open notices right now">
      <span className="pole" aria-hidden="true" />
      <ul>
        {boards.map((b, i) => (
          <li key={b.name} style={{ animationDelay: `${120 + i * 110}ms` }}>
            <Link href={b.to}>
              <span>{b.name}</span>
              <strong>{count(b.n)}</strong>
              <small>open now</small>
            </Link>
          </li>
        ))}
      </ul>
      <p className="studied">{status?.awards ? `${status.awards.toLocaleString("en")} past awards studied` : " "}</p>
    </div>
  );
}

export function Contours() {
  return (
    <svg className="contours" viewBox="0 0 900 520" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
      <g fill="none">
        <path d="M610 60c90-40 210-20 250 60s-10 190-110 220-230-10-260-100 30-140 120-180z" />
        <path d="M630 100c70-30 160-14 190 46s-8 146-84 168-176-8-198-76 22-108 92-138z" />
        <path d="M655 140c50-20 112-8 132 34s-6 100-58 116-122-6-136-52 14-76 62-98z" />
        <path d="M684 178c30-12 66-4 78 20s-4 58-34 68-70-4-78-30 6-44 34-58z" />
        <path d="M120 380c60-70 190-90 280-40s120 150 60 220-200 90-290 30-110-140-50-210z" />
        <path d="M160 410c46-52 144-66 212-30s90 112 44 166-150 68-218 22-82-106-38-158z" />
        <path d="M205 442c30-34 94-44 138-20s60 74 30 110-98 44-142 14-54-70-26-104z" />
        <path d="M-40 150c80-60 200-50 250 20s20 170-60 210-190 20-230-50-40-120 40-180z" />
      </g>
    </svg>
  );
}
