import { api } from "../api";
import { SOURCES } from "../format";
import { useLoad, useTitle } from "../hooks";
import { Blaze } from "../parts/Blaze";
import type { JobState } from "../types";

const FEEDS: [string, string, string][] = [
  ["ted", "live", "Public tenders from the EU and its neighbours above the EU value thresholds."],
  ["fr", "fr", "Smaller public tenders in France."],
  ["fts", "fts", "Higher value public tenders in the United Kingdom."],
  ["cf", "cf", "Lower value public tenders in the United Kingdom."],
  ["sco", "sco", "Public tenders in Scotland."],
  ["grants", "grants", "Grants from United States federal agencies."],
  ["ca", "ca", "Federal and provincial tenders in Canada."],
  ["co", "co", "Public tenders in Colombia."],
  ["za", "za", "Public tenders in South Africa."],
  ["wb", "wb", "Tenders in World Bank projects, mostly in Asia, Africa, the Pacific and Latin America."]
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
      <p className="lede">Tenderfoot reads official notice boards so a small company does not have to. This page says where the notices come from, how they are judged and what is left out.</p>

      <h2>Where the notices come from</h2>
      <div className="scroll">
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
      </div>
      <p>
        {data ? `That is ${data.open.toLocaleString("en")} open notices from ${data.countries} countries, and ${data.awards.toLocaleString("en")} past awards from the EU and the United Kingdom.` : ""}
      </p>
      <p>
        Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>. EU notices are from Tenders Electronic Daily, © European Union.
      </p>

      <h2>How matching works</h2>
      <ol className="numbered">
        <li>Your website is read and turned into a list of things a public buyer could purchase from you, plus things you do not sell.</li>
        <li>Each of those is compared by meaning with every open notice, in any language. The 60 closest go on.</li>
        <li>A decision model reads those 60 one at a time and scores how well each fits what you sell. The best dozen are read again by a more careful model.</li>
        <li>Only notices above a fixed score are shown. Everything else stays hidden, even if that leaves an empty page.</li>
      </ol>

      <h2>How good is it</h2>
      <p>
        We took 18 real companies from different fields and had 286 results judged without showing which method had found them. On the 11 companies kept aside for the final test, 64% of the first eight results were a real fit, and 84% fitted at least in part. The simple method used before, one comparison by meaning, scored 11% and 32%. A separate, stronger AI model did the judging from the title and opening text of each notice, not people from those trades, so treat these as a guide.
      </p>

      <h2>How the bid review works</h2>
      <p>
        An agent opens the official notice and lists what a bidder must have. Each item has to be backed by words that really appear in the notice, or it is thrown away. It then checks the list against the facts you confirmed. A fact you have not given counts as an open question, never as a yes. If you miss something, it looks for firms that won similar contracts.
      </p>
      <p>It does not read the tender documents themselves, which often add requirements.</p>

      <h2>What the trail markers mean</h2>
      <ul className="marker-list">
        <li><Blaze grade="few" label /> Similar contracts drew one or two bids.</li>
        <li><Blaze grade="typical" label /> Three to five bids is normal.</li>
        <li><Blaze grade="crowded" label /> Six or more bidders usually turn up.</li>
        <li><Blaze grade="unknown" label /> Too few similar awards to say, which is usual outside the EU.</li>
      </ul>

      <h2>What is not covered</h2>
      <ul>
        <li>National tenders in Asia and Oceania, apart from World Bank projects. Japan and New Zealand do not allow automated reading, and Australia was offline when we last looked.</li>
        <li>United States federal contracts on SAM.gov, because its data needs a registered key.</li>
        <li>European Union grants from the Funding and Tenders Portal.</li>
        <li>Smaller tenders that only appear on other national or regional portals.</li>
      </ul>

      <h2>Limits</h2>
      <p>
        Tenderfoot runs on free hosting with a fixed daily AI allowance. When it runs out, reading and reviews pause until midnight UTC. Search keeps working.
        {data ? ` Today ${Math.round(used).toLocaleString("en")} of ${data.usage.limits.neurons.toLocaleString("en")} units are used.` : ""}
      </p>
      <p>Titles and summaries are written by small AI models and can be wrong. The official notice is always the authority.</p>

      <h2>Your data</h2>
      <p>
        Tenderfoot keeps the company description and facts you give it, the notices you save and your reviews. It does not ask for a name, an email address or a password. Anyone who has the address of your profile page can open it.
      </p>
    </article>
  );
}
