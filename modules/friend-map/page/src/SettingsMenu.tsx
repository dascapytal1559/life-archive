// A demo's settings (demoMode.ts): a gear at the bottom left of the map, opening a menu above it that holds the view
// choice, the demo's two views (views.ts's DEMO_VIEWS: Orbits and the Spider web), then the open view's settings
// (ViewSettings.tsx), always shown. The captain, 8 December 2026: "a settings icon at the bottom left that opens up the
// settings for each page and also that the orbit view lives there as well ... we don't really show a preview of what
// the selected value is": the gear says nothing of the view shown, and the title at the top left is the page's name
// alone (ViewSwitcher.tsx's PageTitle). It is the seam's Popover (docs/skins.md), as the switcher is, and its panel
// looks as the switcher's does (viewSwitcher.css); opened, the focus goes to the open view's link; Escape, a press
// beside it, Tab out of it or a view picked closes it. The app has the switcher instead, which holds every view.

import { Popover } from "life-archive/sdk/page.ts";
import { ViewSettings } from "./ViewSettings.tsx";
import { ViewLink, type Navigate } from "./ViewSwitcher.tsx";
import { viewsFor } from "./views.ts";
import "./settingsMenu.css";

/** A gear of eight teeth round a hole: the console's settings gear (viewer/console/icons.tsx), drawn the same way. */
const GEAR =
  "M10.57 5.35L10.8 3.08A9 9 0 0 1 13.2 3.08L13.43 5.35A6.8 6.8 0 0 1 15.69 6.29L17.46 4.85A9 9 0 0 1 19.15 6.54L17.71 8.31A6.8 6.8 0 0 1 18.65 10.57L20.92 10.8A9 9 0 0 1 20.92 13.2L18.65 13.43A6.8 6.8 0 0 1 17.71 15.69L19.15 17.46A9 9 0 0 1 17.46 19.15L15.69 17.71A6.8 6.8 0 0 1 13.43 18.65L13.2 20.92A9 9 0 0 1 10.8 20.92L10.57 18.65A6.8 6.8 0 0 1 8.31 17.71L6.54 19.15A9 9 0 0 1 4.85 17.46L6.29 15.69A6.8 6.8 0 0 1 5.35 13.43L3.08 13.2A9 9 0 0 1 3.08 10.8L5.35 10.57A6.8 6.8 0 0 1 6.29 8.31L4.85 6.54A9 9 0 0 1 6.54 4.85L8.31 6.29A6.8 6.8 0 0 1 10.57 5.35zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";

export function SettingsMenu({ current, navigate, names = false }: {
  /** The slug of the view shown, in VIEWS. */
  current: string;
  navigate?: Navigate;
  /** Whether the settings offer Name format, the choice of which names the page shows. */
  names?: boolean;
}) {
  const views = viewsFor({ demo: true });
  const shown = views.find((view) => view.slug === current);
  return (
    <Popover
      label="Settings"
      button={
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
          <path d={GEAR} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      }
      buttonLabel="Settings"
      title="Settings"
      className="settings-menu__button"
      panelClassName="view-switcher__menu settings-menu"
      side="top"
      firstFocus='[aria-current="page"]'
    >
      {(close) => (
        <>
          <span className="view-switcher__group">View</span>
          {views.map((view) => <ViewLink key={view.slug} view={view} current={current} navigate={navigate} onPick={close} />)}
          {shown && <ViewSettings slug={shown.slug} title={shown.title} names={names} demo folds={false} />}
        </>
      )}
    </Popover>
  );
}
