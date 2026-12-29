// How the calendar's events are laid out, set in the rail's settings (Settings.tsx) and kept on this device alone
// (localStorage, each read and write in a try: a device that keeps nothing has the defaults, and a choice lasts while
// the page does). The console's root carries it to the calendar's sheets as --event-gap (week.css, day.css).

import { useState } from "react";

/** The least room between two events in the week and the day, in pixels: its scale and where it starts. */
export const EVENT_GAP = { min: 0, max: 16, step: 1, start: 4 } as const;

export const EVENT_GAP_KEY = "life-archive.console.event-gap";

/** What the device kept, as a whole number on the scale; the start for anything else. */
export function readEventGap(kept: string | null): number {
  const number = kept === null || kept.trim() === "" ? Number.NaN : Number(kept);
  if (!Number.isFinite(number)) return EVENT_GAP.start;
  return Math.min(EVENT_GAP.max, Math.max(EVENT_GAP.min, Math.round(number)));
}

const kept = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A device that keeps nothing: the choice lasts while the page does.
  }
};

export interface EventLook {
  readonly gap: number;
  readonly setGap: (gap: number) => void;
}

/** The events' look, read from this device once, and each change kept there. */
export function useEventLook(): EventLook {
  const [gap, setGap] = useState(() => readEventGap(kept(EVENT_GAP_KEY)));
  return {
    gap,
    setGap: (next) => {
      setGap(next);
      keep(EVENT_GAP_KEY, String(next));
    },
  };
}
