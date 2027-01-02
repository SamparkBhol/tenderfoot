import { Hono, type Context } from "hono";
import type { Fail, ProfileInput, ProfilePatch } from "./catalog";
import { atom } from "./feeds/atom";
import { calendar } from "./feeds/ics";
import { readSite, safeUrl } from "./match/site";
import { mcp } from "./mcp";
import type { Env } from "./model";
import { parseSearch } from "./query";

export { Catalog } from "./catalog";

type Ctx = Context<{ Bindings: Env }>;

const app = new Hono<{ Bindings: Env }>();
const catalog = (env: Env) => env.CATALOG.get(env.CATALOG.idFromName("main"));
const ip = (c: Ctx) => c.req.header("cf-connecting-ip") ?? "unknown";
const isFail = (v: unknown): v is Fail => typeof v === "object" && v !== null && "error" in v && "status" in v;
const missing = (c: Ctx) => c.json({ error: "Not found." }, 404);

async function body<T>(c: Ctx): Promise<T | null> {
  try {
    const text = await c.req.text();
    return text.length > 20000 ? null : (JSON.parse(text) as T);
  } catch {
    return null;
  }
}

function reply(c: Ctx, value: unknown) {
  if (value === null || value === undefined) return missing(c);
  if (isFail(value)) return c.json({ error: value.error }, value.status as 400);
  return c.json(value);
}

app.use("/api/*", async (c, next) => {
  if (!(await catalog(c.env).gate(`a:${ip(c)}`, 180, 60000))) return c.json({ error: "Too many requests. Slow down a little." }, 429);
  await next();
});

app.all("/mcp", async (c) => {
  if (!(await catalog(c.env).gate(`m:${ip(c)}`, 60, 60000))) return c.json({ error: "Too many requests." }, 429);
  return mcp(c.req.raw, catalog(c.env));
});

app.get("/api/search", async (c) => c.json(await catalog(c.env).search(parseSearch(c.req.query()))));

app.get("/api/status", async (c) => {
  const s = await catalog(c.env).status();
  return c.json(s, 200, { "cache-control": "public, max-age=30" });
});

app.post("/api/profiles", async (c) => {
  const input = await body<ProfileInput>(c);
  if (!input) return c.json({ error: "Send JSON with a url or a text field." }, 400);
  return reply(c, await catalog(c.env).createProfile({ url: input.url, text: input.text, name: input.name }, ip(c)));
});

app.get("/api/profiles/:id", async (c) => reply(c, await catalog(c.env).profile(c.req.param("id"))));

app.patch("/api/profiles/:id", async (c) => {
  const patch = await body<ProfilePatch>(c);
  if (!patch) return c.json({ error: "Send JSON." }, 400);
  return reply(c, await catalog(c.env).updateProfile(c.req.param("id"), patch));
});

app.get("/api/profiles/:id/matches", async (c) =>
  reply(c, await catalog(c.env).matches(c.req.param("id"), parseSearch(c.req.query())))
);

app.get("/api/profiles/:id/saved", async (c) => reply(c, await catalog(c.env).saved(c.req.param("id"))));

app.put("/api/profiles/:id/saved/:notice", async (c) =>
  (await catalog(c.env).save(c.req.param("id"), Number(c.req.param("notice")), true)) ? c.json({ saved: true }) : missing(c)
);

app.delete("/api/profiles/:id/saved/:notice", async (c) =>
  (await catalog(c.env).save(c.req.param("id"), Number(c.req.param("notice")), false)) ? c.json({ saved: false }) : missing(c)
);

app.post("/api/titles", async (c) => {
  const input = await body<{ ids?: number[] }>(c);
  if (!input || !Array.isArray(input.ids)) return c.json({ error: "Send JSON with an ids list." }, 400);
  return c.json({ titles: await catalog(c.env).titles(input.ids.slice(0, 30).map(Number), ip(c)) });
});

app.put("/api/profiles/:id/no/:notice", async (c) =>
  (await catalog(c.env).vote(c.req.param("id"), Number(c.req.param("notice")), true)) ? c.json({ hidden: true }) : missing(c)
);

app.delete("/api/profiles/:id/no/:notice", async (c) =>
  (await catalog(c.env).vote(c.req.param("id"), Number(c.req.param("notice")), false)) ? c.json({ hidden: false }) : missing(c)
);

app.get("/api/profiles/:id/direction", async (c) => reply(c, await catalog(c.env).direction(c.req.param("id"))));

app.get("/api/profiles/:id/reviews/:notice", async (c) => {
  const run = await catalog(c.env).review(c.req.param("id"), Number(c.req.param("notice")));
  return c.json({ run });
});

app.post("/api/profiles/:id/reviews/:notice", async (c) =>
  reply(c, await catalog(c.env).startReview(c.req.param("id"), Number(c.req.param("notice")), ip(c)))
);

app.post("/api/profiles/:id/reviews/:notice/outline", async (c) =>
  reply(c, await catalog(c.env).outline(c.req.param("id"), Number(c.req.param("notice"))))
);

app.get("/api/notices/:id", async (c) => reply(c, await catalog(c.env).notice(Number(c.req.param("id")))));

app.post("/api/notices/:id/brief", async (c) => reply(c, await catalog(c.env).brief(Number(c.req.param("id")), ip(c))));

app.get("/api/notices/:id/similar", async (c) => reply(c, await catalog(c.env).similar(Number(c.req.param("id")))));

app.get("/feeds/:id/deadlines.ics", async (c) => {
  const data = await catalog(c.env).saved(c.req.param("id"));
  if (!data) return missing(c);
  return c.body(calendar(`Tenderfoot deadlines, ${data.profile.name}`, data.items, new URL(c.req.url).origin), 200, {
    "content-type": "text/calendar; charset=utf-8",
    "cache-control": "public, max-age=900"
  });
});

app.get("/feeds/:id/matches.xml", async (c) => {
  const data = await catalog(c.env).matches(c.req.param("id"), { fresh: 14, limit: 30 });
  if (!data) return missing(c);
  const url = new URL(c.req.url);
  return c.body(atom(`Tenderfoot matches, ${data.profile.name}`, url.toString(), data.items, url.origin), 200, {
    "content-type": "application/atom+xml; charset=utf-8",
    "cache-control": "public, max-age=900"
  });
});

app.use("/admin/*", async (c, next) => {
  const key = c.env.ADMIN_KEY;
  if (!key || c.req.header("authorization") !== `Bearer ${key}`) return c.json({ error: "Forbidden." }, 403);
  await next();
});

app.get("/admin/segment/:kind/:seg", async (c) => {
  const data = await catalog(c.env).segment(Number(c.req.param("kind")), Number(c.req.param("seg")));
  return data ? c.body(data as unknown as ArrayBuffer, 200, { "content-type": "application/octet-stream" }) : missing(c);
});

app.post("/admin/lab", async (c) => {
  const q = JSON.parse(await c.req.text()) as { model: string; input: unknown; neurons?: number };
  return c.json((await catalog(c.env).lab(q.model, q.input, q.neurons ?? 1)) as object);
});

app.post("/admin/site", async (c) => {
  const q = JSON.parse(await c.req.text()) as { url: string };
  const target = safeUrl(q.url);
  return c.json(target ? await readSite(target).catch((e) => ({ error: String(e) })) : { error: "bad url" });
});

app.post("/admin/candidates", async (c) => {
  const q = JSON.parse(await c.req.text()) as { queries: string[]; per?: number; input?: object };
  return c.json(await catalog(c.env).candidates(q.queries.slice(0, 14), q.per ?? 40, q.input ?? {}));
});

app.post("/admin/:cmd", async (c) => c.json(await catalog(c.env).control(c.req.param("cmd"), (await body(c)) ?? undefined)));

app.notFound((c) => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : missing(c)));

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Something went wrong on our side." }, 500);
});

export default app;
