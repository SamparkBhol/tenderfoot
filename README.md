# Tenderfoot

Paste your company website and see the public contracts and grants that fit what you do. Tenderfoot covers open tenders from the EU and the UK and federal grants from the US, in whatever language they were published.

Live at https://tenderfoot.sampark-bhol.workers.dev

## Why

Public buyers publish on many separate sites, mostly in their own language. A small company either pays for a tracking service or misses the work. This reads the official sources, compares every open notice with what your company sells and puts the closest ones first.

## What you get

* A ranked list with the deadline, the estimated value and the buyer
* Titles in English and a short plain summary of each notice
* Similar contracts awarded before, and who won them
* A calendar feed of saved deadlines and an Atom feed of new matches
* An MCP endpoint at `/mcp`, so an AI assistant can search the same data

No account is needed. Anyone who has the address of a profile page can open it.

## How it works

One Cloudflare Worker serves the site and the API. One Durable Object owns the data. It collects notices on an alarm, embeds each one with a multilingual model and keeps the vectors in memory as 256 signed bytes. A query scans every open notice directly, so there is no separate vector database. Vectors are saved to SQLite in blocks of about a thousand, which keeps the row count inside the free plan.

Past awards are stored as 256 bit codes and compared by counting differing bits.

A daily budget tracks database rows and AI usage and stops background work before a free limit is reached.

## Does the ranking work

`pipeline/evaluate.py` hides the newest awards, builds a profile from each supplier's earlier wins and checks where the hidden win lands. The first run used 8,995 UK awards and 114 suppliers. Ranking by meaning put a real win in the top 10 of 1,931 for 49% of suppliers. Matching on the same category code managed 29%, and random order 1%. Adding award history to the score did not improve it.

That is a small sample from one country. It also uses past wins as the profile, not a website, so expect live results to differ.

## Run it

```
npm install
npx wrangler types
npm run build
npx wrangler dev
```

`npm run deploy` publishes it to your own Cloudflare account.

## Not covered

US federal contracts on SAM.gov, EU grants from the Funding and Tenders Portal, and small tenders that only appear on national portals.

## Data

Notices come from Tenders Electronic Daily, Find a Tender, Contracts Finder and Grants.gov. UK data is used under the Open Government Licence v3.0. The official notice is always the authority.

MIT licensed.
