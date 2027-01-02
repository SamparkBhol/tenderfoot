# Tenderfoot

Paste your company website and see the public contracts and grants you could really win. Tenderfoot reads open notices from almost a hundred countries, throws out the ones that do not fit, and checks whether you meet what the buyer asks for.

Live at https://tenderfoot.sampark-bhol.workers.dev

## Why

Public buyers publish on many separate sites, mostly in their own language. Keyword alerts bury a small company in notices it could never win. The hard part is not finding notices. It is knowing which three out of forty five thousand deserve your week.

## What it does

* Reads your website and works out what a public buyer could purchase from you, and what you do not sell
* Judges the closest notices one by one and shows only the ones that fit, even when that means an empty page
* Reviews a notice for you. It quotes what the buyer asks for, compares it with facts you confirmed, asks for what is missing, suggests partners among past winners and plans the days to the deadline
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

It does not read the tender documents behind the notice, which often add more.

## How it is built

One Cloudflare Worker serves the site and the API. One Durable Object owns the data. It collects notices on an alarm, keeps their vectors in memory as 256 signed bytes each and saves them to SQLite in blocks. More than four hundred thousand past awards sit beside them as 256 bit codes, compared by counting differing bits.

Everything fits inside the free Cloudflare plan. A daily budget tracks database rows and AI usage and pauses work before a limit is reached.

## Sources

Tenders Electronic Daily, BOAMP, Find a Tender, Contracts Finder, Public Contracts Scotland, CanadaBuys, SECOP II in Colombia, eTenders in South Africa, World Bank projects and Grants.gov. UK data is used under the Open Government Licence v3.0. The official notice is always the authority.

Not covered yet are national tenders in Asia and Oceania beyond World Bank projects, US federal contracts on SAM.gov and EU grants.

## Run it

```
npm install
npx wrangler types
npm run build
npx wrangler dev
```

`npm run deploy` publishes it to your own Cloudflare account.

MIT licensed.
