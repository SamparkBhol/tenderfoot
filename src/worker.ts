import { Hono } from "hono";
import type { Env } from "./model";
import { parseSearch } from "./query";

export { Catalog } from "./catalog";

const app = new Hono<{ Bindings: Env }>();
const catalog = (env: Env) => env.CATALOG.get(env.CATALOG.idFromName("main"));

app.get("/api/search", async (c) => c.json(await catalog(c.env).search(parseSearch(c.req.query()))));

app.get("/api/status", async (c) => c.json(await catalog(c.env).status()));

app.post("/admin/:cmd", async (c) => {
  const key = c.env.ADMIN_KEY;
  if (!key || c.req.header("authorization") !== `Bearer ${key}`) return c.json({ error: "forbidden" }, 403);
  return c.json(await catalog(c.env).control(c.req.param("cmd")));
});

app.notFound((c) => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.json({ error: "not found" }, 404)));

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal error" }, 500);
});

export default app;
