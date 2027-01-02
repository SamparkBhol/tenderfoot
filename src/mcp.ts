import type { Catalog, Item } from "./catalog";
import type { SearchInput } from "./query";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const EU = "AT,BE,BG,HR,CY,CZ,DK,EE,FI,FR,DE,GR,HU,IE,IT,LV,LT,LU,MT,NL,PL,PT,RO,SK,SI,ES,SE,IS,LI,NO,CH".split(",");

interface Rpc {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const filters = {
  region: { type: "string", enum: ["eu", "uk", "us"], description: "Limit to the EU and its neighbours, the United Kingdom or the United States." },
  kind: { type: "string", enum: ["tender", "grant"], description: "Limit to public tenders or to grants." },
  closing_within_days: { type: "integer", minimum: 1, maximum: 365, description: "Only notices that close within this many days." },
  limit: { type: "integer", minimum: 1, maximum: 20, description: "How many results to return. Default 8." }
};

const TOOLS = [
  {
    name: "search_opportunities",
    title: "Search open tenders and grants",
    description:
      "Search currently open public tenders (EU, UK) and grants (US) by meaning, in any language. Returns title, buyer, country, deadline, estimated value in euros and the official link.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "What to look for, for example satellite ground station software." }, ...filters },
      required: ["query"]
    }
  },
  {
    name: "match_company",
    title: "Rank opportunities for a company",
    description:
      "Find open tenders and grants a company could bid on, from a short description of what it sells. Each candidate notice is read and judged against the description, and weak ones are left out, so an empty answer means nothing suitable is open. Where enough history exists, a result says how many bidders similar contracts usually drew.",
    inputSchema: {
      type: "object",
      properties: { description: { type: "string", description: "Two or three sentences on what the company provides and to whom." }, ...filters },
      required: ["description"]
    }
  },
  {
    name: "get_opportunity",
    title: "Read one opportunity",
    description: "Full details of one notice by its id, with similar contracts awarded in the past year and who won them.",
    inputSchema: { type: "object", properties: { id: { type: "integer", description: "The id from a search or match result." } }, required: ["id"] }
  }
];

function toInput(a: Record<string, unknown>): SearchInput {
  const region = a.region;
  return {
    countries: region === "eu" ? EU : region === "uk" ? ["GB"] : region === "us" ? ["US"] : undefined,
    kind: a.kind === "tender" || a.kind === "grant" ? a.kind : undefined,
    days: typeof a.closing_within_days === "number" ? a.closing_within_days : undefined,
    limit: Math.max(1, Math.min(20, typeof a.limit === "number" ? a.limit : 8))
  };
}

function slim(it: Item, origin: string) {
  return {
    id: it.id,
    title: it.titleEn ?? it.title,
    kind: it.kind,
    buyer: it.buyer,
    country: it.country,
    deadline: it.deadline ?? null,
    value_eur: it.value ?? null,
    usual_bidders: it.bids ?? null,
    small_firm_win_rate: it.smeRate ?? null,
    page: `${origin}/notice/${it.id}`,
    official_notice: it.url
  };
}

const line = (x: ReturnType<typeof slim>) =>
  `${x.id}. ${x.title} | ${x.buyer}, ${x.country} | closes ${x.deadline ?? "no date"} | ${x.value_eur ? `about EUR ${x.value_eur.toLocaleString("en")}` : "value not stated"}${x.usual_bidders ? ` | usually ${x.usual_bidders} bidders` : ""} | ${x.official_notice}`;

function listing(items: Item[], origin: string) {
  const rows = items.map((i) => slim(i, origin));
  return {
    content: [{ type: "text", text: rows.length ? rows.map(line).join("\n") : "No open notices matched." }],
    structuredContent: { results: rows }
  };
}

const oops = (text: string) => ({ content: [{ type: "text", text }], isError: true });

async function callTool(catalog: DurableObjectStub<Catalog>, name: string, a: Record<string, unknown>, origin: string) {
  if (name === "search_opportunities") {
    if (typeof a.query !== "string" || a.query.trim().length < 2) return oops("Give a query of at least two characters.");
    return listing((await catalog.search({ ...toInput(a), q: a.query.trim().slice(0, 600) })).items, origin);
  }
  if (name === "match_company") {
    if (typeof a.description !== "string" || a.description.trim().length < 20) return oops("Describe the company in at least 20 characters.");
    return listing((await catalog.matchText(a.description.trim().slice(0, 1200), toInput(a))).items, origin);
  }
  if (name === "get_opportunity") {
    const id = Number(a.id);
    const found = Number.isInteger(id) ? await catalog.notice(id) : null;
    if (!found) return oops("No notice has that id. It may have closed.");
    const similar = found.item.kind === "tender" ? (await catalog.similar(id))?.awards ?? [] : [];
    const detail = {
      ...slim(found.item, origin),
      original_title: found.item.title,
      description: found.item.summary,
      procedure: found.item.procedure ?? null,
      published: found.item.published,
      documents: found.item.docs ?? null,
      similar_past_awards: similar.map((s) => ({ title: s.title ?? null, winners: s.winners ?? [], value_eur: s.value ?? null, bids: s.bids ?? null, date: s.date, notice: s.url }))
    };
    return { content: [{ type: "text", text: JSON.stringify(detail, null, 1) }], structuredContent: detail };
  }
  return null;
}

async function handle(msg: Rpc, catalog: DurableObjectStub<Catalog>, origin: string): Promise<object | null> {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(-32600, "Invalid request");
  if (msg.id === undefined) return null;
  if (msg.method === "initialize") {
    const asked = String(msg.params?.protocolVersion ?? "");
    return ok({
      protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
      capabilities: { tools: {} },
      serverInfo: { name: "tenderfoot", title: "Tenderfoot", version: "1.0.0" },
      instructions: "Search and rank currently open public tenders (EU, UK) and grants (US). Use match_company with a description of what a company sells to get ranked opportunities, then get_opportunity for details."
    });
  }
  if (msg.method === "ping") return ok({});
  if (msg.method === "tools/list") return ok({ tools: TOOLS });
  if (msg.method === "tools/call") {
    const name = String(msg.params?.name ?? "");
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
    try {
      const result = await callTool(catalog, name, args, origin);
      return result ? ok(result) : err(-32602, `Unknown tool ${name}`);
    } catch {
      return ok(oops("Tenderfoot could not answer just now. Try again in a moment."));
    }
  }
  return err(-32601, `Method not found ${msg.method}`);
}

export async function mcp(request: Request, catalog: DurableObjectStub<Catalog>): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  let payload: unknown;
  try {
    payload = JSON.parse((await request.text()).slice(0, 100000));
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const origin = new URL(request.url).origin;
  const batch = Array.isArray(payload);
  const messages = (batch ? payload : [payload]) as Rpc[];
  const replies = (await Promise.all(messages.slice(0, 20).map((m) => handle(m, catalog, origin)))).filter((r) => r !== null);
  if (!replies.length) return new Response(null, { status: 202 });
  return Response.json(batch ? replies : replies[0]);
}
