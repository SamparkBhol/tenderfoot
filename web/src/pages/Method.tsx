import { api } from "../api";
import { SOURCES } from "../format";
import { useLoad, useTitle } from "../hooks";
import { Blaze } from "../parts/Blaze";
import type { JobState } from "../types";

const FEEDS: [string, string, string][] = [
  ["ted", "live", "Public tenders from the EU and its neighbours above the EU value thresholds."],
  ["fts", "fts", "Higher value public tenders in the United Kingdom."],
  ["cf", "cf", "Lower value public tenders in the United Kingdom."],
  ["grants", "grants", "Grants from United States federal agencies."]
];

const when = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "not yet";

export function Method() {
  useTitle("How it works");
  const { data } = useLoad(() => api.status(), []);
  const used = data ? Object.values(data.usage.neurons).reduce((a, b) => a + b, 0) : 0;
  return (
    <article className="page prose">
      <h1>How Tenderfoot works</h1>
      <p className="lede">Tenderfoot reads official notice boards so a small company does not have to. This page says where the notices come from, how they are ranked and what is left out.</p>

      <h2>Where the notices come from</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">What it holds</th>
            <th scope="col">Open now</th>
            <th scope="col">Last read</th>
          </tr>
        </thead>
        <tbody>
          {FEEDS.map(([source, job, what]) => (
            <tr key={source}>
              <th scope="row">{SOURCES[source]}</th>
              <td>{what}</td>
              <td>{data ? (data.bySource[source] ?? 0).toLocaleString("en") : ""}</td>
              <td>{data ? when((data.jobs[job] as JobState | undefined)?.ok) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Award history comes from the same sources. {data ? `${data.awards.toLocaleString("en")} past awards are on file.` : ""}</p>

      <p>
        Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>. EU notices are from Tenders Electronic Daily, © European Union.
      </p>
      <p>Award history is still being loaded. Until it is complete, many notices say there is not enough history.</p>

      <h2>How matching works</h2>
      <p>
        A multilingual language model turns each notice, and each company description, into 256 numbers that capture its meaning. A Polish notice and an English company description can then be compared directly, and the closest notices come first.
      </p>
      <p>
        Meaning does nearly all of the ranking. Past awards make small adjustments and supply the facts shown beside each notice, such as how many bids similar contracts drew. In a first test on United Kingdom awards those adjustments did not make the ranking measurably better, so read them as background.
      </p>

      <h2>What the trail markers mean</h2>
      <ul className="marker-list">
        <li><Blaze grade="few" label /> Similar contracts drew one or two bids.</li>
        <li><Blaze grade="typical" label /> Three to five bids is normal.</li>
        <li><Blaze grade="crowded" label /> Six or more bidders usually turn up.</li>
        <li><Blaze grade="unknown" label /> Too few similar awards to say.</li>
      </ul>

      <h2>What is not covered</h2>
      <ul>
        <li>United States federal contracts on SAM.gov, because its data needs a registered key.</li>
        <li>European Union grants from the Funding and Tenders Portal.</li>
        <li>Smaller tenders that only appear on national or regional portals.</li>
        <li>The tender documents themselves. Tenderfoot links to them where the buyer gives an address.</li>
      </ul>

      <h2>Limits</h2>
      <p>
        Tenderfoot runs on free hosting with a fixed daily AI allowance. When it runs out, plain English summaries and website reading pause until midnight UTC. Search and matching keep working.
        {data ? ` Today ${Math.round(used).toLocaleString("en")} of ${data.usage.limits.neurons.toLocaleString("en")} units are used.` : ""}
      </p>
      <p>Titles are translated by a small AI model and can be wrong. The official notice is always the authority.</p>

      <h2>Your data</h2>
      <p>
        Tenderfoot keeps the company description you give it and the notices you save. It does not ask for a name, an email address or a password. Anyone who has the address of your profile page can open it.
      </p>
    </article>
  );
}
