// The panel of everyone on the Events calendar's day, beside the day event by event: the Messages kind's panel
// (messagesView.tsx's dayPanel; sdk/viewer.ts's KindDayPanel), which the calendar hands the day's cards and rows as
// they are, friend map's read out of them here (onTheDay.ts holds its arithmetic). Everyone on the day, the most messages
// first, each with the apps they were messaged on and how many messages and moments, then the day's group chats; the
// captain's choice for reading a day's messages ("actually you know what i would like A"): nothing is read as the day
// opens, a click on someone lists that day's chat with them under their name, a plain list (ChatLines.tsx), and a click
// on another takes its place; a group chat opens the same way. Each chat opened is read then, a page at a time, and kept
// in the trail of content reads (the module's day routes, ../wire.ts, server/dayChats.ts); the day's chats by count are
// metadata, read as the day opens. Nothing of it is kept in the address, so a day opened again reads nothing until
// asked. An open person's chat has "Friend Map", which opens their panel there (it had "Only <name>" too, which
// narrowed the day to them, until the calendar's person filter went: "we don't really need a filtering by person on
// calendar just yet"). People friend map hides (archived, or with a tag its Hide starts on) are left out, and a switch
// over the list shows them. On a desk it is the aside beside the day's list; on a phone's week a chip among the kinds'
// opens it (its icon a group's, its count everyone shown on the day: peopleShownOn), a list the same, under the chips.
// Under the list one line says what the day's counts hold. Each row is a disclosure: a button saying whether its chat
// is open, naming it while it is.

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { counted } from "life-archive/sdk/calendar.ts";
import type { TimelineMessage } from "../contract.ts";
import { Button, Icon, type DayPanelAt } from "life-archive/sdk/viewer.ts";
import { messagedOf } from "../calendarKinds.ts";
import { type DayChat, type DayChatsAnswer, FRIEND_MAP } from "../wire.ts";
import { fetchDayChat, fetchDayChats } from "./chats.ts";
import { ChatLines } from "./ChatLines.tsx";
import { Face } from "./faces.tsx";
import { onDayText, peopleOn, type OnDay } from "./onTheDay.ts";
import "./dayPeople.css";

/** What the day's counts hold, in one line: the Events calendar's days begin at 06:00 until his night settles each, and every message counts. */
export const COUNT_LINE =
  "Counted 06:00 to 06:00, or to when you fell asleep or woke once that night is in. Messages counts every message of the day, groups too; a person's count is their one-to-one chats and what they wrote anywhere else.";

/** The chat open: someone's day, or a group chat's. */
export type Opened = { person: number } | { chat: number };

/** "Messenger", "Messenger, WhatsApp": the apps of someone's one-to-one chats on the day, the most messages first. */
export function appsOf(chats: readonly DayChat[], person: number): string {
  return [...new Set(chats.filter((chat) => chat.type === "direct" && chat.people[0] === person).map((chat) => chat.app))].join(", ");
}

/** A group chat's name: its title, else the first three who wrote that day, else "Group chat". */
export function groupName(chat: DayChat, names: Record<number, string>): string {
  if (chat.title) return chat.title;
  const by = chat.people.slice(0, 3).map((id) => (names[id] ?? `Person ${id}`).split(/\s+/)[0]);
  return by.length === 0 ? "Group chat" : `${by.join(", ")}${chat.people.length > 3 ? " and others" : ""}`;
}

/** Everyone on the day shown: all of them while the switch shows the hidden, else those not hidden. */
export function shownPeople(who: readonly OnDay[], hidden: ReadonlySet<number>, showHidden: boolean): OnDay[] {
  return showHidden ? [...who] : who.filter((on) => !hidden.has(on.id));
}

/** Nobody: whom a module that hides nobody hides. */
const NOBODY: ReadonlySet<number> = new Set();

/** How many the day's People lists: everyone on the day, those friend map hides left out unless shown (its chip's count on a phone's week). */
export const peopleShownOn = ({ cards, rows, hidden, showHidden }: Pick<DayPanelAt, "cards" | "rows" | "hidden" | "showHidden">): number =>
  shownPeople(peopleOn(cards, messagedOf(rows)), hidden[FRIEND_MAP] ?? NOBODY, showHidden).length;

/**
 * The day's People as the calendar hands it the day it read: everyone on its cards (`cards`, of every kind) and whom he
 * messaged (friend map's day rows among `rows`), named by the cards' answers and friend map's names, those friend map
 * hides left out unless shown; an open chat's "Friend Map" opening them where friend map says its people lead.
 */
export function PeopleOnTheDay({ day, loading, isFuture, cards, rows, names, people, hidden, showHidden, onShowHidden, personLink }: DayPanelAt) {
  const who = useMemo(() => peopleOn(cards, messagedOf(rows)), [cards, rows]);
  const named = useMemo(() => ({ ...people, ...names[FRIEND_MAP] }), [people, names]);
  const link = personLink(FRIEND_MAP);
  return (
    <DayPeople
      day={day}
      loading={loading}
      isFuture={isFuture}
      who={who}
      names={named}
      hidden={hidden[FRIEND_MAP] ?? NOBODY}
      showHidden={showHidden}
      onShowHidden={onShowHidden}
      onFriendMap={link?.open}
    />
  );
}

export function DayPeople({
  day, loading, isFuture, who, names, hidden, showHidden, onShowHidden, onFriendMap,
}: {
  day: string;
  loading: boolean;
  isFuture: boolean;
  /** Everyone on the day, the most messages first (friendMap.ts's peopleOn). */
  who: readonly OnDay[];
  names: Record<number, string>;
  /** Who friend map hides, of everyone on the day. */
  hidden: ReadonlySet<number>;
  showHidden: boolean;
  onShowHidden: (show: boolean) => void;
  /** Opens someone's panel in Friend Map; with none, an open chat offers no way there. */
  onFriendMap?: (person: number) => void;
}) {
  const [chats, setChats] = useState<DayChatsAnswer | null>(null);
  useEffect(() => {
    if (isFuture) return;
    const abort = new AbortController();
    fetchDayChats(day, abort.signal).then(setChats, () => undefined);
    return () => abort.abort();
  }, [day, isFuture]);
  const [opened, setOpened] = useState<Opened | null>(null);
  const isOpen = (of: Opened) => opened !== null && ("person" in of ? "person" in opened && opened.person === of.person : "chat" in opened && opened.chat === of.chat);
  const toggle = (of: Opened) => setOpened(isOpen(of) ? null : of);
  // Each row's button names the chat it opens (aria-controls), by the chat's key ("p<person>", "c<chat>").
  const ids = useId();
  const chatId = (of: Opened) => `${ids}-${"person" in of ? `p${of.person}` : `c${of.chat}`}`;

  const shown = shownPeople(who, hidden, showHidden);
  const hiddenCount = who.length - shownPeople(who, hidden, false).length;
  const groups = (chats?.chats ?? []).filter((chat) => chat.type === "group");
  const allNames = { ...chats?.people, ...names };
  const nameOf = (id: number) => allNames[id] ?? `Person ${id}`;

  /** A list of rows, a row under another. */
  const list = (rows: ReactNode) => <div className="cal-dayv__people-list">{rows}</div>;

  /** The chat open, drawn under its row. */
  const chatOf = (of: Opened): ReactNode => {
    if ("person" in of) {
      const on = who.find((w) => w.id === of.person);
      return (
        <OpenChat key={`p${of.person}`} id={chatId(of)} day={day} of={of} count={on?.messages ?? 0} title={nameOf(of.person)}>
          {onFriendMap && (
            <Button className="cal-chat__act" title={`Open ${nameOf(of.person)}'s panel in Friend Map`} onPress={() => onFriendMap(of.person)}>
              Friend Map <Icon name="out" />
            </Button>
          )}
        </OpenChat>
      );
    }
    const chat = groups.find((g) => g.id === of.chat);
    if (!chat) return null;
    return <OpenChat key={`c${of.chat}`} id={chatId(of)} day={day} of={of} count={chat.messages} title={groupName(chat, allNames)} />;
  };

  const personRow = (on: OnDay) => {
    const apps = appsOf(chats?.chats ?? [], on.id);
    const note = [apps, onDayText(on, "moment")].filter(Boolean).join(" · ");
    const of = { person: on.id };
    const open = isOpen(of);
    return (
      <div key={on.id} className={`cal-chat${open ? " is-open" : ""}`}>
        <Button
          className={`cal-person${hidden.has(on.id) ? " is-hidden" : ""}`}
          aria-expanded={open}
          aria-controls={open ? chatId(of) : undefined}
          onPress={() => toggle(of)}
          title={`${nameOf(on.id)} · ${note}`}
        >
          <Face id={on.id} name={nameOf(on.id)} />
          <span className="cal-person__words">
            <span className="cal-person__name">{nameOf(on.id)}</span>
            <span className="cal-person__note">{note}</span>
          </span>
          <Icon name="chevron" className="cal-person__chev" />
        </Button>
        {open && chatOf(of)}
      </div>
    );
  };
  const groupRow = (chat: DayChat) => {
    const of = { chat: chat.id };
    const open = isOpen(of);
    const note = [chat.app, chat.people.length > 0 ? `${counted(chat.people.length, "person", "people")} wrote` : "", counted(chat.messages, "message", "messages")].filter(Boolean).join(" · ");
    const name = groupName(chat, allNames);
    return (
      <div key={chat.id} className={`cal-chat${open ? " is-open" : ""}`}>
        <Button className="cal-person" aria-expanded={open} aria-controls={open ? chatId(of) : undefined} onPress={() => toggle(of)} title={`${name} · ${note}`}>
          <i className="cal-face cal-face--group" aria-hidden="true">
            <Icon name="group" />
          </i>
          <span className="cal-person__words">
            <span className="cal-person__name">{name}</span>
            <span className="cal-person__note">{note}</span>
          </span>
          <Icon name="chevron" className="cal-person__chev" />
        </Button>
        {open && chatOf(of)}
      </div>
    );
  };

  return (
    <>
      <h3>
        People <span className="cal-group__count">{loading ? "" : shown.length}</span>
        {!loading && (hiddenCount > 0 || showHidden) && (
          <Button
            className="cal-hidden-switch"
            pressed={showHidden}
            title={showHidden ? "Leave out the people Friend Map hides (archived, or tagged to hide)" : "Show the people Friend Map hides (archived, or tagged to hide)"}
            onPress={() => onShowHidden(!showHidden)}
          >
            {/* Its name is "3 hidden" whichever it is; pressed says they are shown, and " shown" says it to the eye alone. */}
            {hiddenCount} hidden{showHidden && <span aria-hidden="true"> shown</span>}
          </Button>
        )}
      </h3>
      {isFuture && shown.length === 0 ? null : !loading && shown.length === 0 ? (
        <div className="cal-group__none">Nobody on this day{hiddenCount > 0 && !showHidden ? " but the hidden" : ""}.</div>
      ) : (
        list(shown.map(personRow))
      )}
      {groups.length > 0 && !loading && (
        <>
          <h3 className="cal-people__sub">
            Group chats <span className="cal-group__count">{groups.length}</span>
          </h3>
          {list(groups.map(groupRow))}
        </>
      )}
      {!isFuture && !loading && <p className="cal-count-line">{COUNT_LINE}</p>}
    </>
  );
}

/**
 * A chat opened on the day: its messages that day as a plain list, the first page read as it opens (once, even as
 * React's StrictMode mounts it twice, so one click is one read in the trail), later ones when "Later messages" is
 * pressed; none read for someone with no messages that day.
 */
function OpenChat({ id, day, of, count, title, children }: {
  /** Its element's id, which its row's button names (aria-controls). */
  id: string;
  day: string;
  of: Opened;
  count: number;
  title: string;
  /** What the chat's head offers beside it (an open person's Friend Map). */
  children?: ReactNode;
}) {
  const [messages, setMessages] = useState<TimelineMessage[]>([]);
  const [after, setAfter] = useState<string | null>(null);
  const [busy, setBusy] = useState(count > 0);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const live = useRef(true);
  const read = (from: string | null) => {
    setBusy(true);
    setError(null);
    fetchDayChat(day, of, from).then(
      (page) => {
        if (!live.current) return;
        setMessages((was) => [...was, ...page.messages]);
        setAfter(page.after);
        setBusy(false);
      },
      (e: Error) => {
        if (!live.current) return;
        setError(e.message);
        setBusy(false);
      },
    );
  };
  useEffect(() => {
    live.current = true;
    if (!started.current && count > 0) {
      started.current = true;
      read(null);
    }
    return () => void (live.current = false);
  }, []);
  return (
    <div id={id} className="cal-chat__open">
      {children && <div className="cal-chat__acts">{children}</div>}
      {error && <p className="viewer__error">{error}</p>}
      {count === 0 ? (
        <p className="cal-chat__none">No messages this day.</p>
      ) : (
        <ChatLines messages={messages} chat={"chat" in of ? of.chat : null} label={`${title}'s messages this day`} />
      )}
      {busy && <p className="cal-chat__none">Reading…</p>}
      {!busy && after && (
        <Button className="cal-chat__more" onPress={() => read(after)}>
          Later messages
        </Button>
      )}
    </div>
  );
}
