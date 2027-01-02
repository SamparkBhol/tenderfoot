# Tenderfoot

Win public contracts without a bid team. Paste your company website and Tenderfoot finds the tenders that suit you across almost a hundred countries, tells you which ones you can win, then works through the documents with you until the bid is ready to send.

Live at https://tenderfoot.sampark-bhol.workers.dev

## Why

Public buyers publish on many separate sites, mostly in their own language. Keyword alerts bury a small company in notices it could never win. Then the real work starts, a stack of documents with a hundred demands hidden in it. Large firms have a bid team for that. Small ones give up.

## What it does

* Reads your website and works out what a public buyer could purchase from you, and what you do not sell
* Judges the closest notices one by one and shows only the ones that fit, even when that means an empty page
* Reviews a notice for you. It quotes what the buyer asks for, compares it with facts you confirmed, asks for what is missing, suggests partners among past winners and plans the days to the deadline
* Reads the full tender documents at the bid desk, lists every demand with its page, drafts answers from your own proof and hands you a Word file
* Checks new notices for you every night and tells you when a saved notice changes
* Shows which countries and buyers purchase your kind of work, how many bids they get and who keeps winning
* Gives you a calendar of deadlines, a feed of new matches and an MCP endpoint at `/mcp` for AI assistants

No account is needed. Anyone who has the address of a profile page can open it.

## How matching works

Your offers become a handful of search vectors, including tender titles a buyer might write. Each one scans every open notice in memory, in any language, and the results are merged. A decision model then reads the sixty closest notices and scores each against what you sell. The best twelve are read again by a stronger model. Anything under a fixed score is hidden.

## Does it work

Eighteen real companies were run through the old method, which compared one description with one notice, and through this one. The 286 results were mixed together and judged without showing where each came from. Eleven of the companies were kept aside for the final score.

| First eight results | Old | New |
|---|---|---|
| Real fit | 11% | 64% |
| Fits at least in part | 32% | 84% |

The judge was a separate and stronger AI model that read titles and opening text, not people from those trades. Treat the numbers as a guide.

## How the review works

The agent opens the official notice, lists the requirements and keeps only those whose quoted words really appear in the text. It then works through the list with tools. A requirement counts as met only when it rests on a fact you confirmed. Everything else becomes a question for you. The final verdict comes from plain rules, not from the model.

## How the bid desk works

Documents are opened in the browser and only their text is sent. Passages are ranked against what buyers usually ask for, a decision model drops the ones that ask for nothing, and a stronger model lists the demands in the rest. Each demand must quote words that are really on that page or it is dropped. A second pass with plain rules goes over every page and shows any sentence that says must and is not on the list yet.

Answers come only from the company's website, notes and files. Every claim carries the number of its proof. Names and numbers missing from the proof are caught by rules, then a decision model compares each claim with the text it points to. On 32 claims we wrote to test it, it stopped all 17 that went beyond their proof and sent back 2 of the 15 that did not.

When the free AI for the day is used, documents still get a quick reading with rules in nine languages, and the closer reading follows by itself after the reset.

## How it is built

One Cloudflare Worker serves the site and the API. One Durable Object owns the data. It collects notices on an alarm, keeps their vectors in memory as 256 signed bytes each and saves them to SQLite in blocks. More than four hundred thousand past awards sit beside them as 256 bit codes, compared by counting differing bits.

Everything fits inside the free Cloudflare plan. A daily budget tracks database rows and AI usage and pauses work before a limit is reached.

## Sources

Tenders Electronic Daily, BOAMP, Find a Tender, Contracts Finder, Public Contracts Scotland, CanadaBuys, SECOP II in Colombia, eTenders in South Africa, World Bank and Asian Infrastructure Investment Bank projects, GeBIZ in Singapore, the e-Procurement system in Taiwan, Tenders VIC and Tenders ACT in Australia, and Grants.gov. UK data is used under the Open Government Licence v3.0. The official notice is always the authority.

Not covered yet are India, Japan, New Zealand and most other national portals in Asia and Oceania, US federal contracts on SAM.gov and EU grants.

## Run it

```
npm install
npx wrangler types
npm run build
npx wrangler dev
```

`npm run deploy` publishes it to your own Cloudflare account.

MIT licensed.
