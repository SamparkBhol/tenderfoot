const KEY = "tenderfoot.profile";

export function remembered(): { id: string; name: string } | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as { id: string; name: string }) : null;
  } catch {
    return null;
  }
}

export function remember(id: string, name: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ id, name }));
  } catch {}
}

export function forget() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
