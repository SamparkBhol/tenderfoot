import type { Answer, Bid, ProofText } from "./types";

const SPEC = "Specification.pdf";
const RULES = "Instructions to bidders.pdf";

const site: ProofText = {
  id: 1,
  title: "Your website",
  text: "Brightwater is a family run cleaning company based in Harbourstead since 2011. We clean schools, clinics and libraries, and employ 46 people, all paid at least the living wage."
};
const oakfield: ProofText = {
  id: 2,
  title: "Oakfield Schools case study.docx",
  text: "From 2022 to 2025 we cleaned nine primary schools for the Oakfield Schools group, about 21,000 square metres a day in term time. Term started on time every year and the contract was extended twice."
};
const checks: ProofText = {
  id: 3,
  title: "Staff vetting policy.pdf",
  text: "Every cleaner who works in a school holds an enhanced background check before the first shift. Checks are renewed every three years and the register is held by the office manager."
};
const green: ProofText = {
  id: 4,
  title: "Your note on cleaning products",
  text: "Since January 2025 we use refillable concentrates from one supplier. Plastic bottle waste fell from 1,900 bottles to 240 in the first year."
};
const cover: ProofText = { id: 5, title: "Facts you confirmed", text: "Insurance: public liability of GBP 5 million, renewed in March 2026. Certificates: ISO 9001." };

const answer = (sources: ProofText[], sentences: Answer["sentences"], score: number, done = false): Answer => ({ sources, sentences, score, done: done || undefined, at: 1 });

export const EXAMPLE_COMPANY = "Brightwater Cleaning";

export const EXAMPLE: Bid = {
  id: "example",
  profile: "",
  notice: 0,
  title: "Daily cleaning of 14 primary schools",
  buyer: "Harbourstead Council",
  country: "GB",
  deadline: undefined,
  docs: [
    { name: SPEC, pages: 38, parts: 96 },
    { name: RULES, pages: 12, parts: 31 }
  ],
  state: "ready",
  steps: [],
  parts: 127,
  close: 48,
  criteria: [
    { name: "Quality of the cleaning plan", weight: "40%", quote: "Cleaning plan 40%", doc: RULES, page: 8 },
    { name: "Price", weight: "35%", quote: "Price 35%", doc: RULES, page: 8 },
    { name: "Staff and safeguarding", weight: "15%", quote: "Staff and safeguarding 15%", doc: RULES, page: 9 },
    { name: "Environment", weight: "10%", quote: "Environment 10%", doc: RULES, page: 9 }
  ],
  needs: [
    {
      id: 1,
      kind: "proof",
      need: "Show one contract of similar size in schools within the last five years",
      quote: "Bidders must provide at least one example of a contract of comparable size delivered in schools in the past five years.",
      doc: RULES,
      page: 4
    },
    {
      id: 2,
      kind: "proof",
      need: "Show public liability insurance of at least GBP 10 million",
      quote: "The bidder shall hold public liability insurance of no less than GBP 10,000,000 at the time of contract award.",
      doc: RULES,
      page: 5
    },
    {
      id: 3,
      kind: "answer",
      need: "Describe how you make sure every cleaner is safe to work around children",
      quote: "Describe how you will ensure that all staff working on school premises are suitably vetted, and how records are kept.",
      doc: SPEC,
      page: 11,
      limit: 250
    },
    {
      id: 4,
      kind: "answer",
      need: "Explain how you will take over from the current supplier without missing a day",
      quote: "Explain your approach to mobilisation, including staff transfer, so that there is no interruption of service on 1 September.",
      doc: SPEC,
      page: 17,
      limit: 500
    },
    {
      id: 5,
      kind: "answer",
      need: "Explain how you will cut plastic waste",
      quote: "Set out the measures you will take to reduce single use plastics over the life of the contract.",
      doc: SPEC,
      page: 22,
      limit: 200
    },
    { id: 6, kind: "form", need: "Sign and return the form of tender", quote: "The form of tender (Annex C) must be signed by an authorised person and returned with the bid.", doc: RULES, page: 10 },
    { id: 7, kind: "form", need: "Fill in the price schedule for all 14 schools", quote: "Bidders must complete every line of the price schedule. Incomplete schedules will be rejected.", doc: RULES, page: 10 },
    { id: 8, kind: "rule", need: "Send the bid through the council portal before noon on the closing day", quote: "Tenders must be uploaded to the portal no later than 12:00 on the closing date. Late tenders will not be opened.", doc: RULES, page: 2 }
  ],
  answers: {
    1: answer(
      [oakfield, site],
      [
        { text: "From 2022 to 2025 we cleaned nine primary schools for the Oakfield Schools group.", proof: [2], state: "proven" },
        { text: "That is about 21,000 square metres a day in term time, and the contract was extended twice.", proof: [2], state: "proven" }
      ],
      2.8,
      true
    ),
    2: answer(
      [cover],
      [
        { text: "We hold public liability insurance of GBP 5 million, renewed in March 2026.", proof: [5], state: "proven" },
        { text: "The buyer wants GBP 10 million. Ask your insurer for a letter that confirms the higher cover from the award date.", proof: [], state: "missing" }
      ],
      1.1
    ),
    3: answer(
      [checks, site],
      [
        { text: "Every cleaner holds an enhanced background check before their first shift in a school.", proof: [3], state: "proven" },
        { text: "We renew each check every three years, and our office manager keeps the register.", proof: [3], state: "proven" },
        { text: "Before the contract starts we will give each school a list of the people who will work there.", proof: [], state: "plain" },
        { text: "We have passed 100% of our school safeguarding audits.", proof: [], state: "open", why: "Not found in your evidence: 100%" }
      ],
      2.1
    ),
    5: answer(
      [green],
      [
        { text: "Since January 2025 we have used refillable concentrates, which cut our plastic bottle waste from 1,900 to 240 in the first year.", proof: [4], state: "proven" },
        { text: "We will use the same products in all 14 schools and report the number of bottles saved each term.", proof: [], state: "plain" }
      ],
      2.6
    ),
    8: { sentences: [], sources: [], done: true, at: 1 }
  },
  loose: [
    { text: "Bidders must raise any questions through the portal at least seven days before the closing date.", kind: "rule", doc: RULES, page: 3 },
    { text: "All equipment you bring on site must carry a current electrical test label.", kind: "proof", doc: SPEC, page: 14 }
  ]
};
