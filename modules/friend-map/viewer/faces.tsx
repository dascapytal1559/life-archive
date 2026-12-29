// A person's face on the Events calendar: their initials in a quiet tint from their id (the archive keeps no pictures of
// anyone), in the day's People (DayPeople.tsx; a call's or hangout's card names its people instead; whom he messaged
// each day over the week draws its own, messagesView.tsx's MessagedFaces). In the calendar's look for a face
// (calendar.css's .cal-face), its letters and tint the console's (sdk/viewer.ts's initials and hueOf).

import type { CSSProperties } from "react";
import { hueOf, initials } from "life-archive/sdk/viewer.ts";

/**
 * A person's face: their initials in their tint, their name on hover. Beside their name always (a day's People), so a
 * screen reader skips it: the row is named by the name, not "AS Ada Sample".
 */
export function Face({ id, name }: { id: number; name: string }) {
  return (
    <i className="cal-face" style={{ "--face-h": hueOf(id) } as CSSProperties} title={name} aria-hidden="true">
      {initials(name)}
    </i>
  );
}
