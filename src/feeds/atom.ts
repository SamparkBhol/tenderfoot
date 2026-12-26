import type { Item } from "../catalog";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function atom(title: string, self: string, items: Item[], origin: string): string {
  const updated = new Date().toISOString();
  const entries = items.map((it) => {
    const facts = [it.buyer, it.country, it.deadline ? `deadline ${it.deadline}` : "", it.value ? `about EUR ${it.value.toLocaleString("en")}` : ""]
      .filter(Boolean)
      .join(", ");
    return [
      "<entry>",
      `<id>${origin}/notice/${it.id}</id>`,
      `<title>${esc(it.titleEn ?? it.title)}</title>`,
      `<link href="${origin}/notice/${it.id}"/>`,
      `<updated>${it.published}T00:00:00Z</updated>`,
      `<summary>${esc(facts)}</summary>`,
      "</entry>"
    ].join("");
  });
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `<id>${esc(self)}</id>`,
    `<title>${esc(title)}</title>`,
    `<link rel="self" href="${esc(self)}"/>`,
    `<updated>${updated}</updated>`,
    ...entries,
    "</feed>"
  ].join("\n");
}
