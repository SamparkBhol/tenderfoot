import { resetTime } from "./format";
import type { AwardItem, Bid, BidCard, Brief, Direction, Item, Listing, Matches, Need, Profile, Proof, Run, Status } from "./types";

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
  if (!res.ok || !data) throw new ApiError((data?.error ?? "Something went wrong. Try again in a moment.").replace("{reset}", resetTime()), res.status);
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
  bids: (id: string) => call<{ profile: Profile; bids: BidCard[] }>(`/api/profiles/${id}/bids`),
  openBid: (id: string, notice: number) => call<Bid>(`/api/profiles/${id}/bids`, json("POST", { notice })),
  bid: (id: string) => call<Bid>(`/api/bids/${id}`),
  dropBid: (id: string) => call<{ removed: boolean }>(`/api/bids/${id}`, { method: "DELETE" }),
  addDoc: (id: string, name: string, pages: [number, string][]) => call<Bid>(`/api/bids/${id}/docs`, json("POST", { name, pages })),
  dropDoc: (id: string, name: string) => call<Bid>(`/api/bids/${id}/docs/${encodeURIComponent(name)}`, { method: "DELETE" }),
  noticeFile: async (id: string): Promise<{ file: Blob; name: string }> => {
    const res = await attempt(`/api/bids/${id}/file`);
    if (!res?.ok) throw new ApiError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "The document could not be fetched.", res?.status ?? 0);
    return { file: await res.blob(), name: decodeURIComponent(res.headers.get("x-file-name") ?? "Tender document.pdf") };
  },
  readBid: (id: string) => call<Bid>(`/api/bids/${id}/read`, { method: "POST" }),
  addNeed: (id: string, need: Partial<Need>) => call<Bid>(`/api/bids/${id}/needs`, json("POST", need)),
  dropNeed: (id: string, need: number) => call<Bid>(`/api/bids/${id}/needs/${need}`, { method: "DELETE" }),
  write: (id: string, need: number) => call<Bid>(`/api/bids/${id}/answers/${need}`, { method: "POST" }),
  setAnswer: (id: string, need: number, input: { edited?: string | null; done?: boolean }) => call<Bid>(`/api/bids/${id}/answers/${need}`, json("PUT", input)),
  proofs: (id: string) => call<{ proofs: Proof[] }>(`/api/profiles/${id}/proof`),
  addProof: (id: string, name: string, text: string) => call<{ proofs: Proof[] }>(`/api/profiles/${id}/proof`, json("POST", { name, text })),
  dropProof: (id: string, title: string) => call<{ proofs: Proof[] }>(`/api/profiles/${id}/proof/${encodeURIComponent(title)}`, { method: "DELETE" }),
  similar: (id: number) => call<{ awards: AwardItem[] }>(`/api/notices/${id}/similar`)
};
