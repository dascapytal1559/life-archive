// The Map tab's door to its server (mapWire.ts's MAP_API, server/mapHttp.ts): the map of a set, one item, a feeling
// search, and Make again, sent as JSON from this page as every write is.

import { ApiError } from "life-archive/sdk/viewer.ts";
import { MAP_API, type MapAnswer, type MapItem, type MapSearchAnswer, type MapSet, type MapStatus } from "../mapWire.ts";

async function call<T>(path: string, { method = "GET", body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`${MAP_API}${path}`, {
    method,
    signal,
    cache: "no-store",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const answer = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, answer.error ?? `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export const fetchMap = (set: MapSet, signal?: AbortSignal) => call<MapAnswer>(`?set=${set}`, { signal });
export const fetchMapItem = (set: MapSet, item: number, signal?: AbortSignal) => call<MapItem>(`/items/${item}?set=${set}`, { signal });
export const searchMap = (set: MapSet, q: string, signal?: AbortSignal) => call<MapSearchAnswer>(`/search?${new URLSearchParams({ set, q, limit: "24" })}`, { signal });
export const askMapAgain = (set: MapSet) => call<MapStatus>("/again", { method: "POST", body: { set } });
