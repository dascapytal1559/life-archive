// Friend map's kinds on the Events calendar, their page half (sdk/viewer.ts's CalendarKindView; the shared half is
// ../calendarKinds.ts, the look calendar.css): the Messaged row over the week's lanes, whom he messaged each day as a
// face each, under the days' heads (by his word never a card and never a time), and the panel beside the day's list,
// everyone on the day with that day's chat with each (DayPeople.tsx), which a phone's week opens from its chip, People,
// among the kinds' chips. Calls and hangouts draw nothing of their own.
// viewer.tsx declares them as the module's `calendar`.

import type { CSSProperties } from "react";
import { hueOf, initials, LOCALE, Stop, type CalendarKindView, type PersonLink } from "life-archive/sdk/viewer.ts";
import { MESSAGES, messagedOf, type Messaged } from "../calendarKinds.ts";
import { PeopleOnTheDay, peopleShownOn } from "./DayPeople.tsx";
import "./kinds.tokens.css";
import "./calendar.css";

/** "3 messages". */
const messagesText = (count: number) => `${count.toLocaleString(LOCALE)} ${count === 1 ? "message" : "messages"}`;

/**
 * Whom he messaged on a day, a face each, the most messages first, the first few and how many more; a face opens them
 * where their module says (`link`: friend map's, their panel in Friend Map; with none a face is only shown), and "+N"
 * (the names behind it in its name and its tooltip) opens the day, whose People lists everyone. Each is a stop of the
 * set around it (the week's), its key under the day's (`<day>:face:<id>`, `<day>:more`).
 */
export function MessagedFaces({ day, messaged, people, link, onMore, most = 5 }: {
  day: string;
  messaged: ReadonlyArray<Messaged & { module?: string }>;
  people: Readonly<Record<number, string>>;
  /** Where a face's person leads, by the module whose person they are. */
  link: (module: string | undefined) => PersonLink | undefined;
  /** "+N" pressed: the day opened. */
  onMore: () => void;
  most?: number;
}) {
  const shown = messaged.slice(0, most);
  const more = messaged.length - shown.length;
  if (messaged.length === 0) return null;
  const nameOf = (id: number) => people[id] ?? `Person ${id}`;
  const rest = messaged.slice(most).map((who) => nameOf(who.id)).join(", ");
  return (
    // A group of buttons, each a button to a screen reader.
    <span className="cal-faces" role="group" aria-label="Whom you messaged">
      {shown.map((who) => {
        const name = nameOf(who.id);
        const to = link(who.module);
        if (!to)
          return (
            <span key={who.id} className="cal-face" style={{ "--face-h": hueOf(who.id) } as CSSProperties} title={`${name} · ${messagesText(who.count)}`}>
              {initials(name)}
            </span>
          );
        return (
          <Stop
            key={who.id}
            stop={`${day}:face:${who.id}`}
            className="cal-face"
            data-touch="rare"
            style={{ "--face-h": hueOf(who.id) } as CSSProperties}
            title={`${name} · ${messagesText(who.count)} · open in Friend Map`}
            aria-label={`${name}, ${messagesText(who.count)}. Open in Friend Map.`}
            onClick={() => to.open(who.id)}
          >
            {initials(name)}
          </Stop>
        );
      })}
      {more > 0 && (
        <Stop stop={`${day}:more`} className="cal-face cal-face--more" data-touch="rare" title={`${rest} · open the day`} aria-label={`${more} more: ${rest}. Open the day.`} onClick={onMore}>
          +{more}
        </Stop>
      )}
    </span>
  );
}

/**
 * Whom he messaged, with the Messaged row over the week and the panel of everyone on the day beside the day's list (on
 * a phone's week behind its chip, People, its count everyone it lists): the people their owner hides left out of all of
 * them until they are shown.
 */
export const MESSAGES_VIEW: CalendarKindView = {
  ...MESSAGES,
  weekRow: {
    label: "Messaged",
    title: "Whom you messaged each day",
    height: 30,
    cell: ({ day, loading, rows, names, hidden, showHidden, personLink, openDay }) => {
      if (loading) return null;
      const messaged = messagedOf(rows).filter((who) => showHidden || !hidden[who.module]?.has(who.id));
      // Each named by the module whose people they are; friend map's alone today, so one map of names.
      const people = Object.assign({}, ...[...new Set(messaged.map((who) => who.module))].map((module) => names[module] ?? {})) as Record<number, string>;
      return <MessagedFaces day={day} messaged={messaged} people={people} link={(module) => (module === undefined ? undefined : personLink(module))} onMore={openDay} />;
    },
  },
  dayPanel: {
    label: "Everyone on the day",
    chip: { name: "People", icon: "group", count: peopleShownOn },
    content: (at) => <PeopleOnTheDay {...at} />,
  },
};
