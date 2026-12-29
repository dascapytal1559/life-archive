// The rail's width on a desk (Console.tsx): its edge, the seam's resize handle, which the captain drags between the
// rail's icons alone and a wide rail; the width this device keeps (railWidth.ts); and, with the icons alone, each
// page's name in a note beside its icon when the pointer rests on it or the keyboard comes to it. The console draws
// the width as its grid's first column (`--console-rail` on its root, console.css) and its icons alone by
// `data-rail="icons"` there; a drag moves the column at once, without drawing the console again.

import { useCallback, useEffect, useState, type CSSProperties, type FocusEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { PointerTip, usePointerTip } from "../ui/tip.tsx";
import { ResizeHandle } from "../ui/resize.tsx";
import type { Aspect } from "./registry.ts";
import { iconsOnly, RAIL_BOUNDS, RAIL_WIDTH, RAIL_WIDTH_KEY, railWidthOf, railWidthText, railWidthToStore } from "./railWidth.ts";

/** The rail's width as the console draws it: its root's style and its `data-rail`, and the edge that moves it. */
export interface RailWidth {
  /** On the console's root: its first column's width. */
  style: CSSProperties;
  /** Whether the rail shows its icons alone (as it moves too, not only once it is let go). */
  icons: boolean;
  /** The rail's edge, beside it. */
  edge: ReactNode;
}

/** The rail's width: kept on this device and followed when another tab of it changes it; `root` is the console's own element. */
export function useRailWidth(root: RefObject<HTMLElement | null>, controls: string): RailWidth {
  const [width, setWidth] = useState(() => railWidthOf(read()));
  const [icons, setIcons] = useState(() => iconsOnly(width));
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key !== RAIL_WIDTH_KEY) return;
      const next = railWidthOf(event.newValue);
      setWidth(next);
      setIcons(iconsOnly(next));
    };
    addEventListener("storage", follow);
    return () => removeEventListener("storage", follow);
  }, []);
  const draw = useCallback(
    (next: number) => {
      root.current?.style.setProperty("--console-rail", `${next}px`);
      setIcons(iconsOnly(next));
    },
    [root],
  );
  const commit = useCallback((next: number) => {
    setWidth(next);
    setIcons(iconsOnly(next));
    keep(railWidthToStore(next));
  }, []);
  return {
    style: { "--console-rail": `${width}px` } as CSSProperties,
    icons,
    edge: (
      <ResizeHandle
        label="Resize the rail"
        controls={controls}
        size={width}
        bounds={RAIL_BOUNDS}
        reset={RAIL_WIDTH.own}
        valueText={railWidthText}
        onResize={draw}
        onCommit={commit}
        className="console__rail-edge"
      />
    ),
  };
}

/** What a note beside an icon says: the page's name, and what it holds. */
interface Named {
  name: string;
  blurb?: string;
}

/** What the rail's pages and its foot's button are named by: a page's link (its key) or the foot's button (its label). */
const NAMED = '[data-part="link"][data-key], [data-label]';

/**
 * The notes beside the rail's icons while it shows them alone (`icons`): each page's name and what it holds
 * (`pages`, by key), and Jump to's, shown where the pointer rests and where the keyboard comes, for the eye alone (a
 * screen reader hears each one's name as it always has). Gives the rail's handlers, and the note to draw beside it.
 */
export function useRailTips(icons: boolean, pages: readonly Aspect[]) {
  const tip = usePointerTip<Named>();
  useEffect(() => {
    if (!icons) tip.hide();
  }, [icons, tip]);
  const namedAt = (target: EventTarget | null): [HTMLElement, Named] | undefined => {
    const el = target instanceof Element ? target.closest<HTMLElement>(NAMED) : null;
    if (!el) return undefined;
    const page = el.dataset.key === undefined ? undefined : pages.find((aspect) => aspect.key === el.dataset.key);
    if (page) return [el, { name: page.label, blurb: page.blurb }];
    return el.dataset.label === undefined ? undefined : [el, { name: el.dataset.label }];
  };
  const showAt = (target: EventTarget | null) => {
    const at = icons ? namedAt(target) : undefined;
    if (at) tip.show(at[1], at[0]);
    else tip.hide();
  };
  const hide = () => tip.hide();
  return {
    handlers: {
      onPointerOver: (event: PointerEvent<HTMLElement>) => event.pointerType !== "touch" && showAt(event.target),
      onPointerLeave: hide,
      onPointerDown: hide,
      onFocus: (event: FocusEvent<HTMLElement>) => (event.target instanceof Element && event.target.matches(":focus-visible") ? showAt(event.target) : hide()),
      onBlur: hide,
      onScroll: hide,
    },
    note: (
      <PointerTip handle={tip} className="console__rail-tip" side="right" gap={10}>
        {(named) => (
          <>
            <strong>{named.name}</strong>
            {named.blurb && <span>{named.blurb}</span>}
          </>
        )}
      </PointerTip>
    ),
  };
}

function read(): string | null {
  try {
    return localStorage.getItem(RAIL_WIDTH_KEY);
  } catch {
    return null;
  }
}

/** Keeps the width on this device, or forgets it (null: the rail's own). */
function keep(value: string | null) {
  try {
    if (value === null) localStorage.removeItem(RAIL_WIDTH_KEY);
    else localStorage.setItem(RAIL_WIDTH_KEY, value);
  } catch {
    // Not kept; the rail still moves.
  }
}
