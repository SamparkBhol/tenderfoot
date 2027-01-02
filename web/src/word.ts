import { strToU8, zipSync } from "fflate";
import { GROUPS, STANDS, standing, textOf, where, writes } from "./bid";
import { day } from "./format";
import type { Bid } from "./types";

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const run = (s: string, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
const para = (s: string, style = "", props = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${run(s, props)}</w:p>`;
const cell = (s: string, width: number, head = false) =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E7ECE6"/>' : ""}</w:tcPr>${para(s, "Cell", head ? "<w:b/>" : "")}</w:tc>`;

function table(widths: number[], rows: string[][]): string {
  const border = ["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="9AA59F"/>`).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths
    .map((w) => `<w:gridCol w:w="${w}"/>`)
    .join("")}</w:tblGrid>${rows
    .map((r, i) => `<w:tr>${i ? "" : "<w:trPr><w:tblHeader/></w:trPr>"}${r.map((c, k) => cell(c, widths[k], !i)).join("")}</w:tr>`)
    .join("")}</w:tbl>${para("")}`;
}

const style = (id: string, name: string, size: number, extra = "", before = 0, after = 120) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="${after}"/>${extra}</w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Title", "Title", 44, "", 0, 160)}${style("Heading1", "heading 1", 30, '<w:outlineLvl w:val="0"/>', 360)}${style("Heading2", "heading 2", 24, '<w:outlineLvl w:val="1"/>', 260, 80)}<w:style w:type="paragraph" w:styleId="Cell"><w:name w:val="Table text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="19"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Asked"><w:name w:val="Request"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="240"/></w:pPr><w:rPr><w:i/><w:color w:val="4B5C56"/></w:rPr></w:style></w:styles>`;

function pack(body: string): Uint8Array<ArrayBuffer> {
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1250" w:bottom="1300" w:left="1250" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    ),
    "word/_rels/document.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    ),
    "word/styles.xml": strToU8(STYLES),
    "word/document.xml": strToU8(doc)
  }) as Uint8Array<ArrayBuffer>;
}

const head = (bid: Bid, company: string, what: string) =>
  para(bid.title, "Title") + para(what, "", "<w:b/>") + para(`Buyer: ${bid.buyer}`) + para(`Bidder: ${company}`) + (bid.deadline ? para(`Closing date: ${day(bid.deadline)}`) : "");

export function bidFile(bid: Bid, company: string): Uint8Array<ArrayBuffer> {
  let body = head(bid, company, "Response to the tender");
  for (const g of GROUPS.filter((x) => x.kind === "proof" || x.kind === "answer")) {
    const list = bid.needs.filter((n) => n.kind === g.kind);
    if (!list.length) continue;
    body += para(g.kind === "proof" ? "Our ability to deliver" : "Our proposal", "Heading1");
    for (const n of list) {
      body += para(n.need, "Heading2") + (n.quote ? para(n.quote, "Asked") : "");
      const text = textOf(bid.answers[n.id]).trim();
      body += text ? text.split(/\n+/).map((t) => para(t)).join("") : para("To be written", "", '<w:b/><w:color w:val="C5392D"/>');
    }
  }
  const forms = bid.needs.filter((n) => n.kind === "form");
  if (forms.length) body += para("Forms and declarations enclosed", "Heading1") + table([600, 8800], [["No.", "Document"], ...forms.map((n, i) => [String(i + 1), n.need])]);
  return pack(body);
}

export function checkFile(bid: Bid, company: string): Uint8Array<ArrayBuffer> {
  let body = head(bid, company, "Check list for your team. Do not send this to the buyer");
  body += para("Every demand, where it is written and where you stand", "Heading1");
  body += table(
    [560, 4000, 2500, 2340],
    [["No.", "What the buyer asks for", "Where it says so", "Where you stand"], ...bid.needs.map((n) => [String(n.id), n.need, where(n), writes(n) ? STANDS[standing(n, bid.answers[n.id])] : bid.answers[n.id]?.done ? "Ready" : "To do"])]
  );
  const open = bid.needs.flatMap((n) => {
    const a = bid.answers[n.id];
    return a && !a.done && a.edited === undefined ? a.sentences.filter((s) => s.state === "open" || s.state === "missing").map((s) => [String(n.id), s.text, s.state === "missing" ? "Missing" : (s.why ?? "No proof")]) : [];
  });
  if (open.length) body += para("Claims without proof and missing facts", "Heading1") + table([560, 5400, 3440], [["No.", "Sentence", "What is wrong"], ...open]);
  const traced = bid.needs.flatMap((n) => {
    const a = bid.answers[n.id];
    return a && a.edited === undefined
      ? a.sentences.filter((s) => s.state === "proven").map((s) => [String(n.id), s.text, s.proof.map((p) => a.sources.find((x) => x.id === p)?.title ?? "").filter(Boolean).join(", ")])
      : [];
  });
  if (traced.length) body += para("Where each claim comes from", "Heading1") + table([560, 5400, 3440], [["No.", "Claim", "Proof"], ...traced]);
  if (bid.criteria.length) body += para("How the buyer scores bids", "Heading1") + table([6400, 3000], [["Criterion", "Weight"], ...bid.criteria.map((c) => [c.name, c.weight ?? "Not stated"])]);
  if (bid.loose.length) body += para("Other sentences that say must", "Heading1") + table([6400, 3000], [["Sentence", "Where"], ...bid.loose.map((l) => [l.text, where(l)])]);
  return pack(body);
}

export function download(data: Uint8Array<ArrayBuffer>, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 110).trim() + ".docx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
