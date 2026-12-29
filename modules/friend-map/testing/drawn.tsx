// The drawn views' palette for friend-map's page's tests (page/src/demos/drawnColours.ts), from the real skin file, so a
// test says a view draws with the skin's colours, and a pin says what they were before. Its tests alone import it: it
// starts a component test's page as it is imported (sdk/testingDom.ts), so a test that uses it names jsdom.
//
// - A pin of pure code (a theme, a ring's colour, a scene's constants) takes skinDrawn(): the Drawn the page reads,
//   read here from the skin file by the token files' own reader (readTokens), no page needed.
// - A component test puts the skin into the page with installSkin() (in a beforeAll, its return in the afterAll) and
//   renders the component inside <OnSkin>: the skin's root, the palette read there and the provider under it, as the
//   page has them, so useDrawn() answers as it does on the page and the reader runs its own path (jsdom resolves the
//   tokens).

import { useRef, type ReactNode } from "react";
import { join } from "node:path";
import { installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { DRAWN_TOKENS, drawnOf, DrawnProvider, useDrawnColours, type Drawn } from "../page/src/demos/drawnColours.ts";

/** The page's skin file, by its full path (from this file's folder: a component test's import.meta.url is no file's). */
export const SKIN_FILE = join(import.meta.dirname, "../page/src/friendMap.tokens.css");

let read: Drawn | null = null;

/** The drawn views' palette as the page reads it from its skin (its one look, the night's). */
export function skinDrawn(): Drawn {
  // A test runs loud: drawnOf throws on a wrong token and never gives null here.
  read ??= drawnOf(readTokens([SKIN_FILE], "friend-map").colours(DRAWN_TOKENS, "dark"));
  return read!;
}

/** Puts the Console skin's token file and the page's into the test's page; gives the function that takes them out. */
export function installSkin(): () => void {
  return installTokens([SKIN_FILE]);
}

/** `children` as the page draws its drawn views: inside the skin's root, where the palette is read, under its provider. */
export function OnSkin({ children }: { children?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const drawn = useDrawnColours(root);
  return (
    <div ref={root} data-skin="friend-map" data-theme="dark">
      <DrawnProvider drawn={drawn}>{children}</DrawnProvider>
    </div>
  );
}
