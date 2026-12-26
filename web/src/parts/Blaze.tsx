import { GRADES, type Grade } from "../format";

export function Blaze({ grade, label = false }: { grade: Grade; label?: boolean }) {
  return (
    <span className={`blaze blaze-${grade}`} title={label ? undefined : GRADES[grade]}>
      <svg viewBox="0 0 22 30" aria-hidden="true">
        <rect x="1" y="1" width="20" height="28" rx="2.5" className="blaze-paint" />
        <rect x="1" y="10" width="20" height="10" className="blaze-band" />
        <rect x="1" y="1" width="20" height="28" rx="2.5" className="blaze-edge" />
      </svg>
      {label ? <span>{GRADES[grade]}</span> : <span className="quiet">{GRADES[grade]}</span>}
    </span>
  );
}
