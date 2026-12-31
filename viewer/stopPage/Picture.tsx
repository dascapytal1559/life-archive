// The site's tab, live, under a finger: a tap taps it, a finger drawn across scrolls it, and one held still a moment
// takes hold of what is under it and drags it (a puzzle's slider). A mouse has no need to hold: it drags at once, and
// its wheel scrolls.

import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { At, StopAct } from "../stopWire.ts";
import type { StopHand } from "./link.ts";

/** How far a finger may stray and still be a tap, in CSS pixels. */
const STRAY = 8;
/** How long a finger is still before it takes hold. */
const HOLD_MS = 280;
/** How long the picture's room keeps its size before the tab is laid out for it. */
const SETTLED_MS = 200;
/** How long before a tab that could not be laid out is asked again. */
const AGAIN_MS = 2000;

/** Something done by an owner who was shown the site there is now: why it was not done, or null. */
export type Act = (act: StopAct) => Promise<string | null>;

interface Finger {
  readonly id: number;
  readonly from: At;
  last: { x: number; y: number };
  how: "resting" | "scrolling" | "holding";
  timer: ReturnType<typeof setTimeout> | undefined;
}

const share = (value: number) => Math.min(1, Math.max(0, value));

/** `usable`: whether what is done to it reaches the tab now; an old picture takes nothing. A new `act` is another site's: a finger put down before it is let go of. */
export function Picture({ picture, name, begin: layOut, act, usable }: { picture: string | null; name: string; begin: StopHand["begin"]; act: Act; usable: boolean }) {
  const room = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const finger = useRef<Finger | null>(null);
  const takes = useRef(usable);
  const [held, setHeld] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    takes.current = usable;
    return () => {
      clearTimeout(finger.current?.timer);
      finger.current = null;
      setHeld(null);
    };
  }, [usable, act]);

  useEffect(() => {
    const box = room.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = "";
    let gone = false;
    const begin = async () => {
      const [width, height] = [Math.round(box.clientWidth), Math.round(box.clientHeight)];
      const shape = `${width} ${height}`;
      if (width < 100 || height < 100 || last === shape) return;
      last = shape;
      if ((await layOut(width, height)) || gone || last !== shape) return;
      last = "";
      clearTimeout(timer);
      timer = setTimeout(() => void begin(), AGAIN_MS);
    };
    const watch = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void begin(), last === "" ? 0 : SETTLED_MS);
    });
    watch.observe(box);
    return () => {
      gone = true;
      watch.disconnect();
      clearTimeout(timer);
    };
  }, [layOut]);

  useEffect(() => {
    const box = room.current!;
    const wheel = (event: WheelEvent) => {
      const at = image.current?.getBoundingClientRect();
      if (!at || !takes.current) return;
      event.preventDefault();
      void act({ do: "scroll", x: share((event.clientX - at.left) / at.width), y: share((event.clientY - at.top) / at.height), dx: share(Math.abs(event.deltaX) / at.width) * -Math.sign(event.deltaX), dy: share(Math.abs(event.deltaY) / at.height) * -Math.sign(event.deltaY) });
    };
    // React's own wheel handlers cannot keep the page from scrolling.
    box.addEventListener("wheel", wheel, { passive: false });
    return () => box.removeEventListener("wheel", wheel);
  }, [act]);

  const at = (event: PointerEvent): At => {
    const box = image.current!.getBoundingClientRect();
    return { x: share((event.clientX - box.left) / box.width), y: share((event.clientY - box.top) / box.height) };
  };
  const mark = (event: { clientX: number; clientY: number }) => {
    const box = room.current!.getBoundingClientRect();
    setHeld({ left: event.clientX - box.left, top: event.clientY - box.top });
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (!usable || !image.current || finger.current || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const from = at(event);
    const place = { clientX: event.clientX, clientY: event.clientY };
    const now: Finger = { id: event.pointerId, from, last: { x: event.clientX, y: event.clientY }, how: "resting", timer: undefined };
    const hold = () => {
      now.how = "holding";
      void act({ do: "press", ...from });
      if (event.pointerType !== "mouse") mark(place);
    };
    finger.current = now;
    if (event.pointerType === "mouse") hold();
    else now.timer = setTimeout(hold, HOLD_MS);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const now = finger.current;
    if (!now || now.id !== event.pointerId) return;
    const by = { x: event.clientX - now.last.x, y: event.clientY - now.last.y };
    if (now.how === "resting") {
      if (Math.hypot(by.x, by.y) < STRAY) return;
      clearTimeout(now.timer);
      now.how = "scrolling";
    }
    now.last = { x: event.clientX, y: event.clientY };
    if (now.how === "holding") {
      void act({ do: "move", ...at(event) });
      if (event.pointerType !== "mouse") mark(event);
      return;
    }
    const box = image.current?.getBoundingClientRect();
    if (box) void act({ do: "scroll", ...now.from, dx: by.x / box.width, dy: by.y / box.height });
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const now = finger.current;
    if (!now || now.id !== event.pointerId) return;
    clearTimeout(now.timer);
    finger.current = null;
    setHeld(null);
    if (!image.current) return;
    if (now.how === "holding") void act({ do: "lift", ...at(event) });
    else if (now.how === "resting" && event.type === "pointerup") void act({ do: "tap", ...now.from });
  };

  return (
    <div ref={room} className="stop__picture" aria-disabled={!usable} aria-busy={picture === null} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {picture !== null && <img ref={image} src={picture} alt={name} draggable={false} />}
      {held && <span className="stop__hold" style={held} />}
    </div>
  );
}
