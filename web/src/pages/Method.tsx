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
  ["tw", "tw", "Public tenders in Taiwan from the past two weeks."],
  ["sg", "sg", "Public tenders and quotations in Singapore."],
  ["au", "au", "Australian federal tenders."],
  ["vic", "vic", "State tenders in Victoria, Australia."],
  ["act", "act", "Territory tenders in Canberra, Australia."],
  ["aiib", "aiib", "Tenders in projects of the Asian Infrastructure Investment Bank."],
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
      <p>The review reads the notice only. The documents behind it are read at the bid desk.</p>

      <h2>How the bid desk works</h2>
      <ol className="numbered">
        <li>Your files are opened in your browser. PDF, Word, Excel and zip files work, and only their text is sent.</li>
        <li>Every passage is compared with the things buyers usually ask for. The closest ones are read by a stronger model, which lists each demand with the exact words and the page. A demand whose words are not really on the page is thrown away.</li>
        <li>A second pass, made with plain rules, looks through every page for sentences that say must. Any that are not on the list yet are shown to you, so that nothing is lost quietly.</li>
        <li>Answers are written only from your website, your notes and the files you add. Names and numbers that are not in your proof are marked at once.</li>
        <li>A second model then compares each claim with the proof it points to. In a test of 32 claims it stopped all 17 that said more than their proof, and also sent back 2 of the 15 that were fine. We wrote those claims ourselves, so treat this as a guide as well.</li>
        <li>You check, edit and tick off each point, then download a Word file for the buyer and a check list for yourself.</li>
      </ol>

      <h2>What the trail markers mean</h2>
      <ul className="marker-list">
        <li><Blaze grade="few" label /> Similar contracts drew one or two bids.</li>
        <li><Blaze grade="typical" label /> Three to five bids is normal.</li>
        <li><Blaze grade="crowded" label /> Six or more bidders usually turn up.</li>
        <li><Blaze grade="unknown" label /> Too few similar awards to say, which is usual outside the EU.</li>
      </ul>

      <h2>What is not covered</h2>
      <ul>
        <li>Japan, New Zealand, New South Wales and Western Australia, whose sites do not allow automated reading.</li>
        <li>India, Indonesia and most other Asian countries, apart from projects paid for by the World Bank or the AIIB.</li>
        <li>United States federal contracts on SAM.gov, because its data needs a registered key.</li>
        <li>European Union grants from the Funding and Tenders Portal.</li>
        <li>Smaller tenders that only appear on other national or regional portals.</li>
      </ul>

      <h2>Limits</h2>
      <p>
        Tenderfoot runs on free hosting with a fixed amount of AI each day. Once that is used, new reviews and drafts open again at midnight UTC. Search, saved notices, your bids and a quick reading of documents keep working all day.
        {data ? ` Today ${Math.round(used).toLocaleString("en")} of ${data.usage.limits.neurons.toLocaleString("en")} units are used.` : ""}
      </p>
      <p>Titles and summaries are written by small AI models and can be wrong. The official notice is always the authority.</p>

      <h2>Your data</h2>
      <p>
        Tenderfoot keeps the company description and facts you give it, the notices you save, your reviews, the text of documents you add and your answers. Deleting a bid deletes its documents and answers. It does not ask for a name, an email address or a password. Anyone who has the address of your profile page or a bid can open it, so share those with care.
      </p>
    </article>
  );
}
