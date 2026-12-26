import type { Item } from "../catalog";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 73) {
    let cut = 73;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 73) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

const compact = (iso: string) => iso.replaceAll("-", "");

function nextDay(iso: string): string {
  return new Date(Date.parse(iso + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
}

export function calendar(name: string, items: Item[], origin: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tenderfoot//Deadlines//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${esc(name)}`];
  for (const it of items) {
    if (!it.deadline) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:notice-${it.id}@tenderfoot`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(it.deadline)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(it.deadline))}`,
      `SUMMARY:${esc("Deadline: " + (it.titleEn ?? it.title))}`,
      `DESCRIPTION:${esc(`${it.buyer}, ${it.country}\n${origin}/notice/${it.id}\n${it.url}`)}`,
      `URL:${it.url}`,
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
