// The title at the top left of every page, which is also the view switcher:
// the page's name with a caret beside it, over a small line (the crumb).
// Clicking the name or the caret, or Enter or Space on it, opens the list of
// views: the main views first (Orbits, the Spider web and the City; Orbits 2D is hidden for now), then
// Circles and the Time river, then the frozen views, then the open view's settings, if it has any, in a section set apart
// (ViewSettings.tsx, viewSettings.ts; on a page that shows names, Name format, which
// names it shows, comes first in it), then whatever the page adds (`more`: Add an aspiring friend, on
// Orbits and the Spider web), then, under About the app, the Demo,
// which opens the public demo in a tab of its own (PUBLIC_DEMO in
// src/views.ts). It is the seam's Popover (docs/skins.md), its button in the
// page's h1 and its panel, named Views, opening under the title and the crumb,
// at their left edge: opened, the focus goes to the open view's link; Escape,
// a click elsewhere, Tab out of it, or a link followed closes it, and every
// close but a click elsewhere puts the focus back on the title. Links are real
// links, so a view can open in a new tab; `navigate` lets the map views switch
// between themselves in place. A demo (demoMode.ts) has no switcher: its title
// is the page's name alone (PageTitle), and its two views and their settings are
// in the menu at the bottom left (SettingsMenu.tsx).

import { type ReactNode, useRef } from "react";
import { Popover } from "life-archive/sdk/page.ts";
import { ViewSettings } from "./ViewSettings.tsx";
import { address } from "./mount.ts";
import { MAIN_VIEWS, PUBLIC_DEMO, VIEWS, viewsFor, type ViewInfo } from "./views.ts";
import "./viewSwitcher.css";

export type Navigate = (to: string) => (event: React.MouseEvent) => void;

/** A demo's title, where the switcher is in the app: the page's name alone, in the same place and look. */
export function PageTitle() {
  return (
    <div className="view-switcher">
      <h1>Friend Map</h1>
    </div>
  );
}

export function ViewSwitcher({ current, crumb, navigate, names = false, more }: {
  /** The slug of the view shown, in VIEWS. */
  current: string;
  /** The small line over the title. */
  crumb: string;
  navigate?: Navigate;
  /** Whether the settings offer Name format, the choice of which names the page shows. */
  names?: boolean;
  /** What the page adds to the list, after the settings, given the way to close the list. */
  more?: (close: () => void) => ReactNode;
}) {
  // The panel opens against the crumb and the title together, as it did when it hung from them: their left edge, 6 px under.
  const ref = useRef<HTMLDivElement>(null);
  const title = VIEWS.find((view) => view.slug === current)?.title ?? "Views";
  return (
    <div className="view-switcher" ref={ref}>
      <span className="view-switcher__crumb">{crumb}</span>
      <Popover
        label="Views"
        title="Switch view"
        button={
          <>
            {title}
            <svg width="12" height="12" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5 L5 6.5 L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </>
        }
        className="view-switcher__button"
        panelClassName="view-switcher__menu"
        around={(button) => <h1>{button}</h1>}
        anchor={ref}
        firstFocus='[aria-current="page"]'
      >
        {(close) => <ViewList current={current} navigate={navigate} names={names} more={more} onPick={close} />}
      </Popover>
    </div>
  );
}

/**
 * A view's link in a menu of views (the switcher's, a demo's settings menu): a real link, marked the page while it is
 * the view shown; followed, `onPick` closes the menu and `navigate` switches the view in place.
 */
export function ViewLink({ view, current, navigate, onPick }: { view: Pick<ViewInfo, "slug" | "path" | "title">; current: string; navigate?: Navigate; onPick: () => void }) {
  return (
    <a
      href={address(view.path)}
      aria-current={view.slug === current ? "page" : undefined}
      onClick={(event) => {
        onPick();
        navigate?.(view.path)(event);
      }}
    >
      {view.title}
    </a>
  );
}

/**
 * What the switcher's panel holds: the main views, Circles and the Time river, the frozen views, the current
 * view's settings if it has any (with `names`, Name format first among them), then the Demo (the public demo, in a
 * new tab). `onPick` closes the panel, as a link is followed or `more` acts.
 */
function ViewList({ current, navigate, onPick, names = false, more }: {
  current: string;
  navigate?: Navigate;
  onPick: () => void;
  names?: boolean;
  more?: (close: () => void) => ReactNode;
}) {
  const offered = viewsFor();
  // A hidden view is not listed, but opened by its address it keeps its settings here.
  const views = offered.filter((view) => !view.hidden);
  const main = views.filter((view) => MAIN_VIEWS.includes(view.slug));
  const others = views.filter((view) => !MAIN_VIEWS.includes(view.slug));
  const shown = offered.find((view) => view.slug === current);
  const link = (view: ViewInfo, go?: Navigate) => <ViewLink key={view.slug} view={view} current={current} navigate={go} onPick={onPick} />;
  return (
    <>
      <span className="view-switcher__group">Main views</span>
      {main.map((view) => link(view, navigate))}
      {others.some((view) => !view.frozen) && <span className="view-switcher__group">Other views</span>}
      {others.filter((view) => !view.frozen).map((view) => link(view, navigate))}
      <span className="view-switcher__group" title="Kept working as they are, with no new features">Frozen</span>
      {others.filter((view) => view.frozen).map((view) => link(view, navigate))}
      {shown && <ViewSettings slug={shown.slug} title={shown.title} names={names} />}
      {more?.(onPick)}
      <span className="view-switcher__group">About the app</span>
      <a
        href={PUBLIC_DEMO}
        target="_blank"
        rel="noopener noreferrer"
        title="The public demo, in a new tab: the map views, for showing friend-map to someone"
        onClick={onPick}
      >
        Demo
      </a>
    </>
  );
}
