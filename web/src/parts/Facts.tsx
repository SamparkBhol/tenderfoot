import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { FactKey, Facts, Profile } from "../types";

const FIELDS: [FactKey, string][] = [
  ["country", "Where you are based"],
  ["staff", "How many people, in which roles"],
  ["revenue", "Yearly revenue, last three years"],
  ["references", "Similar projects you delivered"],
  ["certificates", "Certificates you hold"],
  ["languages", "Languages you can work in"],
  ["insurance", "Liability insurance"],
  ["other", "Anything else a buyer asks for"]
];

export function FactsForm({ profile, onSaved }: { profile: Profile; onSaved: () => void }) {
  const [facts, setFacts] = useState<Facts>(profile.facts);
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");

  async function save(e: FormEvent) {
    e.preventDefault();
    setState("saving");
    const full = Object.fromEntries(FIELDS.map(([k]) => [k, facts[k]?.trim() ?? ""]));
    try {
      await api.updateProfile(profile.id, { facts: full });
      setState("idle");
      onSaved();
    } catch {
      setState("failed");
    }
  }

  return (
    <form className="facts-form" onSubmit={save}>
      <p>The bid review only relies on what you confirm here. Leave blank what you do not want to share.</p>
      {FIELDS.map(([key, label]) => {
        const hint = profile.hints[key];
        return (
          <div key={key} className="fact">
            <label>
              <span>{label}</span>
              <input type="text" maxLength={400} value={facts[key] ?? ""} onChange={(e) => setFacts({ ...facts, [key]: e.target.value })} />
            </label>
            {hint && !facts[key] ? (
              <p className="hint">
                Your website seems to say “{hint}”.{" "}
                <button type="button" className="plain" onClick={() => setFacts({ ...facts, [key]: hint })}>
                  Use it
                </button>
              </p>
            ) : null}
          </div>
        );
      })}
      <button type="submit" className="go small" disabled={state === "saving"}>
        {state === "saving" ? "Saving" : "Save facts"}
      </button>
      {state === "failed" ? <p className="form-error">That did not save. Try again.</p> : null}
    </form>
  );
}
