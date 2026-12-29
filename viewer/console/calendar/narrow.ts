// What kind of screen the calendar is on, followed as it changes: a phone's, at the console's own break (console.css),
// and a touch screen's (a coarse pointer), where a key's hint says nothing.

import { useEffect, useState } from "react";

const PHONE = "(max-width: 899px)";
const TOUCH = "(pointer: coarse)";

/** Whether the window matches `query`, followed as it changes. */
function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const follow = () => setMatches(media.matches);
    follow();
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [query]);
  return matches;
}

/** Whether the screen is a phone's. */
export const useNarrow = (): boolean => useMedia(PHONE);

/** Whether the pointer is a finger (a touch screen): no keyboard to hint at. */
export const useTouch = (): boolean => useMedia(TOUCH);
