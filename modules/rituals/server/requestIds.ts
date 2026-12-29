// The request ids of the writes the archive makes to rituals' store by itself: the journal habit's tick (journalTick.ts)
// and a re-file of a day whose close moved (refile.ts). Each is made from what it writes about, so either finds in the
// store's audit (`history`) what an earlier run, or the other, did. The store takes an id for one content alone, and an
// audit keeps its ids for good, so an id's form never changes.

import type { JournalSourceFacts } from "../services.ts";

/** What the request id of each of the journal's own ticks begins with, and so that of the audit of its event. */
export const TICK_REQUEST = "archive-journal-tick-";

/** The request id of the `nth` tick from `source`: a second only once the re-file took the first back (journalTick.ts's tickDay). */
export const tickRequestId = (source: JournalSourceFacts, nth = 1): string => `${TICK_REQUEST}${source.id}:ritual${nth === 1 ? "" : `-${nth}`}`;

/** The request id of a re-file's put of the event `id` on its new date, and of the rest of its move: the check-in it gave its date taken back (the journal's own tick alone), its removal beside another doing of the habit, or as the date's last (whose tick is taken back next). */
export const refileRequestId = (id: string, step: "ritual" | "checkin" | "remove" | "remove-last" | "untick"): string => `archive-refile-${id}:${step}`;
