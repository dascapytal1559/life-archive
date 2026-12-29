// Arrange, the Inventory page's one edit (Desk.tsx offers it on a desk-sized screen, never in the static demo): he
// drags a thing to where it stands on the desk, or a card's corner to its width, or moves the focused one with the
// arrow keys (Shift for five times as far) and + and − for its width. What he moves is drawn where he has it at once (a
// draft), and kept by the archive when he lets go, or a moment after his last key: each a PUT of the thing's places
// (../wire.ts's placesUrl), sent one after another in the order made, answered with every item as it now stands. Undo
// puts the last kept move back, through the same door; a refusal says why and draws the thing where the archive has it.

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "life-archive/sdk/viewer.ts";
import { placesUrl, PLACE_BOUNDS, type ItemsAnswer, type Place } from "../wire.ts";

/** Sets item `id`'s places on its desk (null for none): every item as the archive now has them, or an ApiError with its words. */
export async function putPlaces(id: number, at: readonly Place[] | null): Promise<ItemsAnswer> {
  const res = await fetch(placesUrl(id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ at }) });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as ItemsAnswer;
}

/** `value` held to [least, most]. */
const held = (value: number, [least, most]: readonly [number, number]): number => Math.min(most, Math.max(least, value));

/** A place held to the desk: its foot on the desk, its width in bounds. */
export const onDesk = (place: Place): Place => ({ ...place, across: held(place.across, PLACE_BOUNDS.across), back: held(place.back, PLACE_BOUNDS.back), wide: held(place.wide, PLACE_BOUNDS.wide) });

/** Item `id`'s places with its `index`th set to `place` (a thing with none yet gets that one alone). */
export const withPlace = (at: readonly Place[] | null, index: number, place: Place): Place[] => (at === null ? [place] : at.map((one, i) => (i === index ? place : one)));

/** How far a key moves a thing, or widens it, as a share of the desk; Shift five times as far. */
const KEY_STEP = { move: 0.01, wide: 0.005, shift: 5 };

/** How long after his last key a move is kept, ms. */
const KEY_SETTLE_MS = 500;

/** A key's move of a place, or null for a key that moves nothing. */
export function keyMove(key: string, shift: boolean, place: Place): Place | null {
  const by = shift ? KEY_STEP.shift : 1;
  const move = KEY_STEP.move * by, wide = KEY_STEP.wide * by;
  switch (key) {
    case "ArrowLeft":
      return onDesk({ ...place, across: place.across - move });
    case "ArrowRight":
      return onDesk({ ...place, across: place.across + move });
    case "ArrowUp":
      return onDesk({ ...place, back: place.back - move });
    case "ArrowDown":
      return onDesk({ ...place, back: place.back + move });
    case "+":
    case "=":
      return onDesk({ ...place, wide: place.wide + wide });
    case "-":
    case "_":
      return onDesk({ ...place, wide: place.wide - wide });
    default:
      return null;
  }
}

/** A thing as Arrange reads it: its number and its places as the archive has them. */
export interface Placed {
  id: number;
  at: Place[] | null;
}

export interface Arranging {
  /** Whether he is arranging. */
  on: boolean;
  begin: () => void;
  /** Keeps what is still settling, then stops. */
  done: () => void;
  /** Each thing's places as he has them now, where they differ from the archive's. */
  drafts: ReadonlyMap<number, Place[] | null>;
  /** Draws item `id` at `at` while he moves it, not yet kept. */
  draft: (id: number, at: Place[] | null) => void;
  /** Keeps item `id`'s draft now (he let go), or `soon`, a moment after his last key. */
  keep: (id: number, soon?: boolean) => void;
  /** Takes item `id`'s draft away, unkept (a drag the browser called off). */
  drop: (id: number) => void;
  undo: () => void;
  canUndo: boolean;
  /** Why the last write was refused, or null. */
  problem: string | null;
}

/** Arrange over `things` (the archive's places), each kept answer handed to `onItems`. */
export function useArrange(things: readonly Placed[], onItems: (answer: ItemsAnswer) => void): Arranging {
  const [on, setOn] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlyMap<number, Place[] | null>>(new Map());
  const [undos, setUndos] = useState<ReadonlyArray<{ id: number; at: Place[] | null }>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const thingsRef = useRef(things);
  thingsRef.current = things;
  // Each item's places as the archive had them when he began to move it, for its undo.
  const before = useRef(new Map<number, Place[] | null>());
  // Each item's newest draft's number, so an answer to an older write leaves a newer draft drawn.
  const version = useRef(new Map<number, number>());
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  const settle = useCallback(() => {
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
  }, []);
  useEffect(() => settle, [settle]);

  const forget = useCallback((id: number, sent: number | null) => {
    if (sent !== null && version.current.get(id) !== sent) return;
    setDrafts((now) => {
      const next = new Map(now);
      next.delete(id);
      return next;
    });
  }, []);

  /** Sends item `id`'s places `at`, after every write before it; `sent` is the draft it keeps (null for an undo). */
  const send = useCallback(
    (id: number, at: Place[] | null, sent: number | null) => {
      queue.current = queue.current.then(async () => {
        try {
          onItems(await putPlaces(id, at));
          setProblem(null);
          forget(id, sent);
        } catch (error) {
          setProblem(`The place could not be kept: ${error instanceof Error ? error.message : String(error)}`);
          forget(id, null);
        }
      });
    },
    [forget, onItems],
  );

  const draft = useCallback((id: number, at: Place[] | null) => {
    if (!draftsRef.current.has(id)) before.current.set(id, thingsRef.current.find((thing) => thing.id === id)?.at ?? null);
    version.current.set(id, (version.current.get(id) ?? 0) + 1);
    setDrafts((now) => new Map(now).set(id, at));
    draftsRef.current = new Map(draftsRef.current).set(id, at);
  }, []);

  const keepNow = useCallback(
    (id: number) => {
      const timer = timers.current.get(id);
      if (timer !== undefined) clearTimeout(timer);
      timers.current.delete(id);
      if (!draftsRef.current.has(id)) return;
      const at = draftsRef.current.get(id)!;
      const was = before.current.get(id) ?? null;
      before.current.delete(id);
      if (JSON.stringify(was) === JSON.stringify(at)) return forget(id, version.current.get(id) ?? 0);
      setUndos((now) => [...now, { id, at: was }]);
      send(id, at, version.current.get(id) ?? 0);
    },
    [forget, send],
  );

  const keep = useCallback(
    (id: number, soon = false) => {
      if (!soon) return keepNow(id);
      const timer = timers.current.get(id);
      if (timer !== undefined) clearTimeout(timer);
      timers.current.set(id, setTimeout(() => keepNow(id), KEY_SETTLE_MS));
    },
    [keepNow],
  );

  const drop = useCallback(
    (id: number) => {
      before.current.delete(id);
      forget(id, null);
    },
    [forget],
  );

  const undo = useCallback(() => {
    const last = undos[undos.length - 1];
    if (last === undefined) return;
    setUndos((now) => now.slice(0, -1));
    draft(last.id, last.at);
    before.current.delete(last.id);
    send(last.id, last.at, version.current.get(last.id) ?? 0);
  }, [draft, send, undos]);

  const done = useCallback(() => {
    for (const id of [...timers.current.keys()]) keepNow(id);
    setOn(false);
    setUndos([]);
  }, [keepNow]);

  return { on, begin: () => setOn(true), done, drafts, draft, keep, drop, undo, canUndo: undos.length > 0, problem };
}
