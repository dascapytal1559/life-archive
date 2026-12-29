// The vault's app in one frame, kept across the page's tabs: the console calls a view's component as a function, so
// every view's VaultFrame is the same element to React, and a tab moves that frame on rather than making another. It
// moves by location.replace, not by a new src: a new src is an entry in the browser's history of its own, so Back would
// have to be pressed twice for each tab. The frame's window is another origin's, and replacing its location is one of
// the few things that allows.

import { useContext, useEffect, useReducer, useRef, useState } from "react";
import { LookContext } from "life-archive/sdk/viewer.ts";
import { configuredSite, vaultAddress } from "./address.ts";

/** The vault's page `section`; with no vault set, how to set one. */
export function VaultFrame({ section, title }: { section: string; title: string }) {
  const site = configuredSite();
  if (site === null) {
    return (
      <p className="viewer__message">
        No gift card vault is set: add the line <code>GIFT_CARDS_URL=https://your-vault.example/gift-cards/</code>, with your vault&apos;s address, to
        the life archive&apos;s <code>.env.local</code> and restart its server.
      </p>
    );
  }
  return <Frame site={site} section={section} title={title} />;
}

function Frame({ site, section, title }: { site: string; section: string; title: string }) {
  // The app follows prefers-color-scheme, which inside a frame is the frame element's color-scheme.
  const look = useContext(LookContext);
  const [, follow] = useReducer((turn: number) => turn + 1, 0);
  useEffect(() => {
    addEventListener("popstate", follow);
    return () => removeEventListener("popstate", follow);
  }, []);
  const address = vaultAddress(section, site, location.search, location.hash);
  // src is the address it opened at and never changes, or React would set it again on each move.
  const [opened] = useState(address);
  const frame = useRef<HTMLIFrameElement>(null);
  const showing = useRef(address);
  useEffect(() => {
    if (address === showing.current) return;
    showing.current = address;
    frame.current?.contentWindow?.location.replace(address);
  }, [address]);
  // Without clipboard-write, a frame of another origin cannot copy, and the vault's copy of a card's code would fail.
  return <iframe ref={frame} className="embed__frame" src={opened} title={title} allow="clipboard-write" style={{ colorScheme: look }} />;
}
