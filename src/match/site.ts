import { clip } from "../lib/util";

const MAX_BYTES = 600000;
const MAX_TEXT = 6000;
const AGENT = "TenderfootBot/1.0 (company profile reader)";
const ABOUT = /\/(about|about-us|company|what-we-do|products?|solutions?|services?|technology|platform|capabilities)\/?$/i;

export interface SiteText {
  url: string;
  title: string;
  description: string;
  text: string;
}

export function safeUrl(input: string): URL | null {
  let raw = input.trim();
  if (!raw || raw.length > 300) return null;
  if (!/^https?:\/\//i.test(raw)) raw = "https://" + raw;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!host.includes(".") || host === "localhost" || host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (/\.(local|internal|lan|home|corp|test|invalid)$/.test(host)) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  url.hash = "";
  url.username = "";
  url.password = "";
  return url;
}

async function capped(res: Response): Promise<Response> {
  const reader = res.body?.getReader();
  if (!reader) return new Response("");
  const parts: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return new Response(new Blob(parts), { headers: { "content-type": "text/html; charset=utf-8" } });
}

async function read(url: URL): Promise<{ page: SiteText; links: string[] } | null> {
  const res = await fetch(url.toString(), {
    headers: { "user-agent": AGENT, accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
    signal: AbortSignal.timeout(9000)
  });
  const final = safeUrl(res.url || url.toString());
  if (!res.ok || !final || !(res.headers.get("content-type") ?? "").includes("html")) return null;
  let title = "";
  let description = "";
  let skip = 0;
  let size = 0;
  const parts: string[] = [];
  const links: string[] = [];
  let current = "";
  const flush = () => {
    const t = current.replace(/\s+/g, " ").trim();
    if (t.length > 2 && size < MAX_TEXT) {
      parts.push(t);
      size += t.length;
    }
    current = "";
  };
  const rewriter = new HTMLRewriter()
    .on("title", { text: (t) => void (title += t.text) })
    .on('meta[name="description"], meta[property="og:description"]', {
      element: (e) => void (description ||= e.getAttribute("content") ?? "")
    })
    .on("script, style, noscript, svg, nav, footer, form, header", {
      element: (e) => {
        skip++;
        e.onEndTag(() => void skip--);
      }
    })
    .on("h1, h2, h3, p, li", {
      element: (e) => {
        flush();
        e.onEndTag(flush);
      },
      text: (t) => {
        if (!skip) current += t.text;
      }
    })
    .on("a[href]", { element: (e) => void links.push(e.getAttribute("href") ?? "") });
  await rewriter.transform(await capped(res)).arrayBuffer();
  flush();
  return {
    page: { url: final.toString(), title: clip(title, 200), description: clip(description, 500), text: clip(parts.join("\n"), MAX_TEXT) },
    links
  };
}

export async function readSite(input: URL): Promise<SiteText | null> {
  const home = await read(input);
  if (!home) return null;
  const base = new URL(home.page.url);
  const next = home.links
    .map((href) => {
      try {
        return new URL(href, base);
      } catch {
        return null;
      }
    })
    .find((u) => u && u.hostname === base.hostname && ABOUT.test(u.pathname) && u.pathname !== base.pathname);
  if (!next || home.page.text.length > 3500) return home.page;
  const more = await read(next).catch(() => null);
  return more ? { ...home.page, text: clip(`${home.page.text}\n${more.page.text}`, MAX_TEXT) } : home.page;
}
