import type { AwardItem, Brief, Direction, Item, Listing, Matches, Profile, Run, Status } from "./types";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function attempt(path: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(path, init);
  } catch {
    return null;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const safe = !init?.method || init.method === "GET" || init.method === "PUT" || init.method === "DELETE";
  let res = await attempt(path, init);
  if (safe && (!res || res.status >= 500)) {
    await new Promise((r) => setTimeout(r, 600));
    res = await attempt(path, init);
  }
  if (!res) throw new ApiError("Could not reach Tenderfoot. Check your connection and try again.", 0);
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new ApiError(data?.error ?? "Something went wrong. Try again in a moment.", res.status);
  return data;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body)
});

export const api = {
  status: () => call<Status>("/api/status"),
  search: (query: string) => call<Listing>(`/api/search?${query}`),
  createProfile: (input: { url?: string; text?: string; name?: string }) =>
    call<{ profile: Profile }>("/api/profiles", json("POST", input)),
  profile: (id: string) => call<Profile>(`/api/profiles/${id}`),
  updateProfile: (id: string, patch: Partial<Profile>) => call<Profile>(`/api/profiles/${id}`, json("PATCH", patch)),
  matches: (id: string, query: string) => call<Matches>(`/api/profiles/${id}/matches?${query}`),
  direction: (id: string) => call<Direction>(`/api/profiles/${id}/direction`),
  hide: (id: string, notice: number, on: boolean) => call<{ hidden: boolean }>(`/api/profiles/${id}/no/${notice}`, { method: on ? "PUT" : "DELETE" }),
  review: (id: string, notice: number) => call<{ run: Run | null }>(`/api/profiles/${id}/reviews/${notice}`),
  startReview: (id: string, notice: number) => call<Run>(`/api/profiles/${id}/reviews/${notice}`, { method: "POST" }),
  outline: (id: string, notice: number) => call<Run>(`/api/profiles/${id}/reviews/${notice}/outline`, { method: "POST" }),
  saved: (id: string) => call<Listing>(`/api/profiles/${id}/saved`),
  save: (id: string, notice: number, on: boolean) =>
    call<{ saved: boolean }>(`/api/profiles/${id}/saved/${notice}`, { method: on ? "PUT" : "DELETE" }),
  titles: (ids: number[]) => call<{ titles: Record<string, string> }>("/api/titles", json("POST", { ids })),
  notice: (id: number) => call<{ item: Item; brief: Brief | null }>(`/api/notices/${id}`),
  brief: (id: number) => call<{ brief: Brief }>(`/api/notices/${id}/brief`, { method: "POST" }),
  similar: (id: number) => call<{ awards: AwardItem[] }>(`/api/notices/${id}/similar`)
};
