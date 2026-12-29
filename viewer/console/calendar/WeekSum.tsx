// A kind's day's summary in its row over the week (kindView.ts's KindWeekRow), which opens the day: the agents' messages,
// a module's day total. A stop of the week's (WeekList.tsx draws the week as one Tab stop, the seam's stops), keyed under
// its day, its icon and its words; its look is the calendar's (calendar.css's .cal-wsum) and its kind's own by its
// `className` (its colour by `cal-card--<kind>`). A file of its own, with no sheet, so a module's page half that draws
// one (sdk/viewer.ts hands it on) loads no sheet of the calendar's as it loads: the week's own (week.css) comes with
// the calendar, after the console's.

import type { ReactNode } from "react";
import { Stop } from "../../ui/stops.tsx";
import { Icon, type IconDrawing, type IconName } from "../icons.tsx";

/** A row's day's summary that opens the day: its stop's key (under its day), its classes, its icon, its title and its name for a screen reader. */
export function WeekSum({ stop, className, icon, title, label, onOpen, children }: {
  stop: string;
  className: string;
  icon: IconName | IconDrawing;
  title: string;
  label: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <Stop stop={stop} className={`cal-wsum ${className}`} data-touch="common" title={title} aria-label={label} onClick={onOpen}>
      <Icon name={icon} />
      <span>{children}</span>
    </Stop>
  );
}
