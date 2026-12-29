// The drawn views' colours: every colour a view that paints in code draws with (the Spider web, Orbits and Circles,
// Orbits 3D, the City, the rivers, Reciprocity, and their small parts), read from the page's skin
// (friendMap.tokens.css, its "Drawn views" and the names beside them; docs/skins.md's "Drawn views"). Its contract:
//
// - **One read, at the page's root.** useDrawnColours reads DRAWN_TOKENS through the skin's reader (useColours,
//   sdk/page.ts) where the page's root sits (Demos.tsx's), inside the skin's root; nothing else reads a token for a view,
//   and nothing off the page (the still web's canvas, a halo sprite, an atlas) reads one at all. The page's own parts
//   that take a colour from it (the person panel's glow, panelGlow.ts) take it as it is read, null included, and keep
//   the stylesheet's colours without one.
// - **Drawn**: those tokens as plain `#rrggbb` strings, the form every colour helper on this page takes (themeColour.ts's
//   `rgba`, `oklch` and `turned`, identicon.ts's OKLab `mix`), grouped as the views use them. A drawn token is opaque:
//   the helpers read `#rrggbb` alone (anything else turns black without a word), so a token with an alpha is wrong as
//   one not set is (the reader's rule, wrongToken): drawnOf throws while developing, naming it, and in a built page
//   says so on the console and the drawn views draw nothing until the skin is right: the rest of the page (its header,
//   the person panel) is drawn as ever. Alphas stay numbers in code, beside the drawing.
// - **Handed on.** <DrawnProvider> goes round the drawn views alone (Demos.tsx's stage); a React component under it
//   takes it with useDrawn() (an error outside one, never a fallback); code that is not React (a canvas's draw
//   functions, a WebGL scene) takes it as an argument from the component that owns it, the Drawn first.
// - **A change of skin remounts.** The provider draws its children only once the palette is read, keyed on it, so a
//   new palette mounts the views afresh: a view or scene never takes a new palette in place, and is made with the one
//   it is given. A colour worked out from the palette is cached by the Drawn object
//   (drawnOnce, drawnCache), never by a colour alone, so one palette's colour never reaches another.
// - **Data stays data.** A person's colours, which friend group takes which of the twelve, a setting's preset swatches
//   and its default pick are not here: this is the skin's part alone.

import { createContext, createElement, useContext, useMemo, type ReactNode, type RefObject } from "react";
import { css, useColours, wrongToken, type Palette } from "life-archive/sdk/page.ts";
import type { Hex } from "./themeColour.ts";

/** The friend groups' twelve colours, the biggest group's first. */
const GROUP_TOKENS = [
  "--fm-group-1", "--fm-group-2", "--fm-group-3", "--fm-group-4", "--fm-group-5", "--fm-group-6",
  "--fm-group-7", "--fm-group-8", "--fm-group-9", "--fm-group-10", "--fm-group-11", "--fm-group-12",
] as const;

/** Every token the drawn views read, in Drawn's order. */
export const DRAWN_TOKENS = [
  "--c-page", "--c-text", "--c-muted", "--fm-me", "--fm-them", "--fm-warm", "--fm-cool", "--fm-loner", "--fm-sheen", "--fm-shade", "--fm-sun-core",
  ...GROUP_TOKENS,
  "--fm-ring-stop-2", "--fm-ring-stop-3", "--fm-ring-stop-4",
  "--fm-web-ground", "--fm-web-dark", "--fm-web-strand", "--fm-web-beam", "--fm-web-split",
  "--fm-city-name", "--fm-city-picked", "--fm-city-avenue", "--fm-city-you", "--fm-city-glow", "--fm-city-neon", "--fm-city-neon-white",
] as const;

export type DrawnToken = (typeof DRAWN_TOKENS)[number];

/** The drawn views' colours, each `#rrggbb` (its token beside it). */
export interface Drawn {
  /** The marks every view shares. */
  readonly marks: {
    /** The ground the views draw on, and ink on light marks (--c-page). */
    readonly ground: Hex;
    /** Light text and marks (--c-text). */
    readonly text: Hex;
    /** Quiet marks: secondary text, axes, guides (--c-muted). */
    readonly muted: Hex;
    /** You, the sun (--fm-me); and the other person, wherever the two are told apart (--fm-them). */
    readonly me: Hex;
    readonly them: Hex;
    /** Moving in and moving out (the comet trails: --fm-warm, --fm-cool). */
    readonly warm: Hex;
    readonly cool: Hex;
    /** Someone in no friend group (--fm-loner). */
    readonly loner: Hex;
    /** The light a flash or a glint goes toward (--fm-sheen), and the shadow a haze or a scrim is made of (--fm-shade). */
    readonly sheen: Hex;
    readonly shade: Hex;
    /** The sun's white-hot core (--fm-sun-core). */
    readonly sunCore: Hex;
  };
  /** The friend groups' twelve colours, the biggest group's first (--fm-group-1 to --fm-group-12): communityColor. */
  readonly groups: readonly Hex[];
  /** The guide rings' gradient after the sun's own colour, out to the furthest ring (--fm-ring-stop-2 to -4). */
  readonly rings: readonly [Hex, Hex, Hex];
  /** The Spider web's own. */
  readonly web: {
    /** Amber's ground (--fm-web-ground), the dark its spider is made of (--fm-web-dark), its strands (--fm-web-strand). */
    readonly ground: Hex;
    readonly dark: Hex;
    readonly strand: Hex;
    /** The beam's teal: Amber's rings, and in every colour the beam, the scan line and the eyes (--fm-web-beam). */
    readonly beam: Hex;
    /** The chromatic split's pink (--fm-web-split). */
    readonly split: Hex;
  };
  /** The City's. */
  readonly city: {
    /** The signs: the names (--fm-city-name), whoever is picked out (--fm-city-picked), the avenues (--fm-city-avenue), the tower's "you" (--fm-city-you). */
    readonly name: Hex;
    readonly picked: Hex;
    readonly avenue: Hex;
    readonly you: Hex;
    /** The City's one cyan glow: someone to reach out to, the legend's key (--fm-city-glow). */
    readonly glow: Hex;
    /** Its two lights as sRGB, which its shaders take in linear light: the cyan (--fm-city-neon) and the white-hot (--fm-city-neon-white). */
    readonly neon: Hex;
    readonly neonWhite: Hex;
  };
}

/**
 * The palette the reader gives for DRAWN_TOKENS as Drawn. A token with an alpha is wrong by the reader's own rule
 * (wrongToken): thrown while developing, naming it; in a built page said on the console, with null, so nothing is drawn.
 */
export function drawnOf(palette: Palette<DrawnToken>): Drawn | null {
  const seeThrough = DRAWN_TOKENS.find((name) => palette[name].a !== 1);
  if (seeThrough) {
    return wrongToken(`${seeThrough} has an alpha of ${palette[seeThrough].a}: a drawn view's colour is opaque (its alphas stay numbers in code, and the views' colour helpers read #rrggbb alone), so the skin sets it without one`);
  }
  const hex = (name: DrawnToken): Hex => css(palette[name]) as Hex;
  return {
    marks: {
      ground: hex("--c-page"),
      text: hex("--c-text"),
      muted: hex("--c-muted"),
      me: hex("--fm-me"),
      them: hex("--fm-them"),
      warm: hex("--fm-warm"),
      cool: hex("--fm-cool"),
      loner: hex("--fm-loner"),
      sheen: hex("--fm-sheen"),
      shade: hex("--fm-shade"),
      sunCore: hex("--fm-sun-core"),
    },
    groups: GROUP_TOKENS.map(hex),
    rings: [hex("--fm-ring-stop-2"), hex("--fm-ring-stop-3"), hex("--fm-ring-stop-4")],
    web: { ground: hex("--fm-web-ground"), dark: hex("--fm-web-dark"), strand: hex("--fm-web-strand"), beam: hex("--fm-web-beam"), split: hex("--fm-web-split") },
    city: {
      name: hex("--fm-city-name"),
      picked: hex("--fm-city-picked"),
      avenue: hex("--fm-city-avenue"),
      you: hex("--fm-city-you"),
      glow: hex("--fm-city-glow"),
      neon: hex("--fm-city-neon"),
      neonWhite: hex("--fm-city-neon-white"),
    },
  };
}

const DrawnContext = createContext<Drawn | null>(null);

/**
 * The drawn views' palette, read where `ref`'s element sits (inside the skin's root) and again as the skin changes: null
 * until it is read, and in a built page while a token is wrong; thrown while developing (drawnOf, the reader).
 */
export function useDrawnColours(ref: RefObject<Element | null>): Drawn | null {
  const palette = useColours(ref, DRAWN_TOKENS);
  return useMemo(() => (palette ? drawnOf(palette) : null), [palette]);
}

/** `drawn` for the drawn views under it: drawn only once there is one, and keyed on it, so a change of skin mounts them afresh. */
export function DrawnProvider({ drawn, children }: { drawn: Drawn | null; children?: ReactNode }) {
  const key = useMemo(() => JSON.stringify(drawn), [drawn]);
  return drawn && createElement(DrawnContext.Provider, { key, value: drawn }, children);
}

/** The drawn views' palette, for a component under <DrawnProvider>; throws outside one. */
export function useDrawn(): Drawn {
  const drawn = useContext(DrawnContext);
  if (!drawn) throw new Error("useDrawn() was called outside <DrawnProvider>: a drawn view takes its colours from the provider round the drawn views (Demos.tsx), or a test's (modules/friend-map/testing/drawn.tsx)");
  return drawn;
}

/** A friend group's colour (a person's `community`: 0 the biggest), the lone ones' grey for none (below 0). */
export function communityColor(drawn: Drawn, community: number): Hex {
  return community < 0 ? drawn.marks.loner : drawn.groups[community % drawn.groups.length]!;
}

/** `make` worked out once for each palette: the same Drawn gives the same result, another Drawn its own. */
export function drawnOnce<T>(make: (drawn: Drawn) => T): (drawn: Drawn) => T {
  const made = new WeakMap<Drawn, { value: T }>();
  return (drawn) => {
    let entry = made.get(drawn);
    if (!entry) {
      entry = { value: make(drawn) };
      made.set(drawn, entry);
    }
    return entry.value;
  };
}

/**
 * `make` worked out once for each palette and key (a colour picked), kept apart palette by palette; past `limit` keys
 * for one palette its cache starts again, since a colour picker dragged makes a new key every step.
 */
export function drawnCache<T>(make: (drawn: Drawn, key: string) => T, limit = 32): (drawn: Drawn, key: string) => T {
  const caches = new WeakMap<Drawn, Map<string, { value: T }>>();
  return (drawn, key) => {
    let cache = caches.get(drawn);
    if (!cache) {
      cache = new Map();
      caches.set(drawn, cache);
    }
    let entry = cache.get(key);
    if (!entry) {
      if (cache.size > limit) cache.clear();
      entry = { value: make(drawn, key) };
      cache.set(key, entry);
    }
    return entry.value;
  };
}
