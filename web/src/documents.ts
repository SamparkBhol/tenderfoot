import { strFromU8, unzipSync } from "fflate";

export interface Paper {
  name: string;
  pages: [number, string][];
}

export interface PdfPage {
  getTextContent: () => Promise<{ items: unknown[] }>;
}

export interface PdfFile {
  numPages: number;
  getPage: (n: number) => Promise<PdfPage>;
}

const MAX_PAGES = 900;
const MAX_FILES = 24;
const PAGE_CHARS = 2600;

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(Number(e[1] === "x" ? `0x${e.slice(2)}` : e.slice(1)) || 32) : (entities[e] ?? m)));

export function withoutFurniture(pages: string[]): string[] {
  if (pages.length < 5) return pages;
  const shape = (l: string) => l.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
  const seen = new Map<string, number>();
  for (const p of pages) for (const l of new Set(p.split("\n").map(shape))) if (l) seen.set(l, (seen.get(l) ?? 0) + 1);
  return pages.map((p) =>
    p
      .split("\n")
      .filter((l) => (seen.get(shape(l)) ?? 0) < Math.max(4, pages.length * 0.45))
      .join("\n")
  );
}

export async function pdfPages(pdf: PdfFile, onPage?: (done: number, of: number) => void): Promise<[number, string][]> {
  const of = Math.min(pdf.numPages, MAX_PAGES);
  const raw: string[] = [];
  for (let n = 1; n <= of; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    let text = "";
    let lastY: number | null = null;
    for (const it of items as { str?: string; hasEOL?: boolean; transform?: number[] }[]) {
      if (typeof it.str !== "string") continue;
      const y = it.transform?.[5] ?? null;
      if (it.str && lastY !== null && y !== null && Math.abs(y - lastY) > 3 && !/\n$/.test(text)) text += "\n";
      text += it.str + (it.hasEOL ? "\n" : "");
      if (it.str) lastY = y;
    }
    raw.push(text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n"));
    onPage?.(n, of);
  }
  return withoutFurniture(raw).map((t, i): [number, string] => [i + 1, t]);
}

function paged(text: string): [number, string][] {
  const out: [number, string][] = [];
  let page = "";
  for (const line of text.split("\n")) {
    if (page.length + line.length > PAGE_CHARS && page) {
      out.push([out.length + 1, page]);
      page = "";
    }
    page += `${line}\n`;
  }
  if (page.trim()) out.push([out.length + 1, page]);
  return out;
}

export function docxPages(files: Record<string, Uint8Array>): [number, string][] {
  const main = files["word/document.xml"];
  if (!main) return [];
  const text = strFromU8(main)
    .replace(/<w:(?:lastRenderedPageBreak|br w:type="page")\s*\/>/g, "\f")
    .replace(/<w:tab\b[^>]*\/>/g, " ")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<\/w:(?:p|tr)>|<w:br\b[^>]*\/>/g, "\n")
    .replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, "")
    .replace(/<[^>]+>/g, "");
  const clean = decode(text).replace(/\n\s*\|/g, " |").replace(/\n{3,}/g, "\n\n");
  const parts = clean.split("\f");
  return parts.length > 2 ? parts.map((t, i): [number, string] => [i + 1, t]) : paged(clean.replace(/\f/g, "\n"));
}

export function sheetPages(files: Record<string, Uint8Array>): [number, string][] {
  const shared = files["xl/sharedStrings.xml"];
  const words = shared ? [...strFromU8(shared).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, "").replace(/<[^>]+>/g, ""))) : [];
  return Object.keys(files)
    .filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f))
    .sort((a, b) => Number(/(\d+)\.xml/.exec(a)?.[1]) - Number(/(\d+)\.xml/.exec(b)?.[1]))
    .map((f, i): [number, string] => {
      const rows = [...strFromU8(files[f]).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
        [...r[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)]
          .map(([, attr, body]) => {
            const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? "";
            return /t="s"/.test(attr) ? (words[Number(v)] ?? "") : decode(v);
          })
          .filter((v) => v.trim())
          .join(" | ")
      );
      return [i + 1, rows.filter(Boolean).join("\n")];
    });
}

async function openPdf(data: Uint8Array): Promise<PdfFile> {
  const lib = await import("pdfjs-dist");
  lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
  return (await lib.getDocument({ data }).promise) as unknown as PdfFile;
}

async function readBytes(name: string, data: Uint8Array, say: (text: string) => void, depth = 0): Promise<Paper[]> {
  const kind = name.toLowerCase().split(".").pop() ?? "";
  if (kind === "pdf" || (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44)) {
    const pdf = await openPdf(data);
    return [{ name, pages: await pdfPages(pdf, (d, of) => (d === of || d % 10 === 0) && say(`Reading ${name}, page ${d} of ${of}`)) }];
  }
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const wanted = unzipSync(data, { filter: (f) => f.originalSize < 40_000_000 && !/\.(png|jpe?g|gif|emf|wmf|dwg|mp4)$/i.test(f.name) });
    if (wanted["word/document.xml"]) return [{ name, pages: docxPages(wanted) }];
    if (wanted["xl/workbook.xml"]) return [{ name, pages: sheetPages(wanted) }];
    if (depth > 1) return [];
    const out: Paper[] = [];
    for (const [path, bytes] of Object.entries(wanted)) {
      if (out.length >= MAX_FILES || !bytes.length || /(^|\/)(__MACOSX|\.)/.test(path) || !/\.(pdf|docx|xlsx|zip|txt|csv|md|html?)$/i.test(path)) continue;
      out.push(...(await readBytes(path.split("/").pop()!, bytes, say, depth + 1).catch(() => [])));
    }
    return out;
  }
  if (/^(txt|csv|md|html?|xml|json)$/.test(kind)) {
    const text = new TextDecoder().decode(data);
    return [{ name, pages: paged(/html?|xml/.test(kind) ? decode(text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ")) : text) }];
  }
  throw new Error(kind === "doc" || kind === "xls" ? `${name} is in an old Office format. Save it as ${kind}x and add it again.` : `${name} is not a file type that can be read. Use PDF, Word, Excel, text or a zip of them.`);
}

export async function readFile(file: Blob, name: string, say: (text: string) => void): Promise<Paper[]> {
  say(`Opening ${name}`);
  const papers = await readBytes(name, new Uint8Array(await file.arrayBuffer()), say);
  const good = papers.filter((p) => p.pages.some(([, t]) => t.trim().length > 40));
  if (!good.length) throw new Error(`${name} has no text in it. It is probably a scan, so run it through text recognition first.`);
  return good;
}
