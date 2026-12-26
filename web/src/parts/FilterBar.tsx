import type { Filters } from "../filters";

interface Props {
  value: Filters;
  onChange: (next: Filters) => void;
}

function Choice<K extends keyof Filters>({ label, field, options, value, onChange }: Props & { label: string; field: K; options: [Filters[K] & string, string][] }) {
  return (
    <label className="choice">
      <span>{label}</span>
      <select value={value[field] as string} onChange={(e) => onChange({ ...value, [field]: e.target.value })}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FilterBar({ value, onChange }: Props) {
  return (
    <form className="filters" onSubmit={(e) => e.preventDefault()}>
      <Choice label="Where" field="region" value={value} onChange={onChange} options={[["all", "Everywhere"], ["eu", "EU and neighbours"], ["uk", "United Kingdom"], ["us", "United States"]]} />
      <Choice label="Type" field="kind" value={value} onChange={onChange} options={[["all", "Tenders and grants"], ["tender", "Tenders"], ["grant", "Grants"]]} />
      <Choice label="Size" field="size" value={value} onChange={onChange} options={[["any", "Any value"], ["small", "Under €100k"], ["mid", "€100k to €1m"], ["large", "Over €1m"]]} />
      <Choice label="Closing" field="within" value={value} onChange={onChange} options={[["any", "Any time"], ["14", "Within 2 weeks"], ["30", "Within a month"], ["90", "Within 3 months"]]} />
      <label className="tick">
        <input type="checkbox" checked={value.sme} onChange={(e) => onChange({ ...value, sme: e.target.checked })} />
        <span>Open to small firms</span>
      </label>
    </form>
  );
}
