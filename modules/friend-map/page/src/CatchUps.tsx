// Events in the person panel: their hangouts (catch-ups, src/catchUps.ts: time with people in person) listed under a
// heading that opens and closes them (closed to start), the latest first, each with its hours (a trip's in all, over
// how many days), its date and time (a trip's first to last), whoever else was there (a name opens their panel) and its
// note; and Add event, which opens the form (EventForm.tsx) that adds a hangout or a call you log yourself (manual_call:
// with one or more people, each on one of their accounts, calls.ts). A hangout can take more people by name and say how
// many more were there unnamed (the wedding: "+ 20 others"), who take a share of its worth. Anyone at a hangout or on a
// call less than wholly involved (InvolvedPerson: below 100, set with the CLI or the agents' door) shows how much beside
// their name ("Bea (at 10)"), and the person whose panel it is beside the hangout or call ("at 10"); the form keeps it
// as it was, and carries it when a hangout becomes a call or back. Adding, changing and deleting each show the change
// chip, whose Undo takes it back (changeChip.ts). On a read-only page the list alone shows. Every word for a hangout
// comes from eventWords.ts.
// Each hangout also sits in the person's chat (Timeline.tsx) at its time, or at the start of its day without one (a trip
// where it began; ChatCatchUp), and so does each call logged (ChatLoggedCall), with the imported calls; a click on
// either opens the form on its kind, with Delete, and its toggle makes it the other kind (hangoutOfCall, callOfHangout),
// saved as one change. An imported call never opens the form, so it stays a call. A day's heading there offers
// "+ event" on that day (NewChatEvent).
//
// The focus: the form takes it as it opens, in place of what opened it (Add event hides, a row or a bubble gives way to
// it), and as it closes it goes back to what opened it, drawn again (useRefocus); a row's Delete hands it to the row
// that takes its place, else the one before, else the heading.
//
// The form is EventForm.tsx, the people on an event EventPeople.tsx, the time box TimeBox.tsx, what the form edits
// eventDrafts.ts and what it saves eventSaves.ts.

import { useRef, useState } from "react";
import { useRefocus } from "life-archive/sdk/page.ts";
import type { CatchUp, GroupPerson, PersonCall } from "./archive.ts";
import { archiveApi } from "./archiveApi.ts";
import { callDuration, callPlatformName } from "./calls.ts";
import { catchUpDayCount, catchUpTitle, catchUpWhen, INVOLVEMENT_FULL, involvementLabel, othersLabel, timeLabel } from "./catchUps.ts";
import { callDraftOf, newEvent } from "./eventDrafts.ts";
import { EventForm } from "./EventForm.tsx";
import { removeCall, removeCatchUp } from "./eventSaves.ts";
import { HANGOUT } from "./eventWords.ts";
import { useNames } from "./names.ts";
import { Name } from "./PersonParts.tsx";
import { useReadOnly } from "./readOnly.ts";
import { dayKey, timeOfDay } from "./time.ts";
import { useArchive } from "./useArchive.ts";

/** How many are listed before "Show all". */
const FIRST = 3;

/** What an involvement below 100 says when pointed at. */
const INVOLVEMENT_TITLE = "How involved they were, of 100: the part of its time that counts for them";

/**
 * The person's hangouts (`catchUps`, the latest first, loaded by the panel) under a "Hangouts · 2" heading that opens
 * and closes the list (open as `open` says, the panel's choice: closed whenever it opens, as they sit in the chat too),
 * with "Add event" at the heading's right, open or closed; Edit and Delete on each; `onOpenPerson` opens someone else
 * who was there.
 */
export function CatchUpsField({ person, catchUps, open, onToggle, onOpenPerson }: {
  person: GroupPerson;
  catchUps: CatchUp[] | undefined;
  open: boolean;
  onToggle: (open: boolean) => void;
  onOpenPerson: (id: number) => void;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [all, setAll] = useState(false);
  const readOnly = useReadOnly();
  const refocus = useRefocus();
  const field = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const list = catchUps ?? [];
  const shown = all ? list : list.slice(0, FIRST);
  /** The rows listed now, in order. */
  const rows = () => [...(field.current?.querySelectorAll<HTMLElement>(".catch-ups__row") ?? [])];
  /** A row's Edit, else (the row not listed now) the heading. */
  const editOf = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>(".catch-ups__edit") ?? toggle.current;
  /** The form closes: the focus goes back to what opened it. */
  const done = () => {
    const was = editing;
    refocus.after(() => (was === "new" ? add.current : editOf(rows().find((row) => row.dataset.catchUp === String(was)))));
    setEditing(null);
  };
  return (
    <div className="field" ref={field}>
      <span className="field__head">
        <button ref={toggle} type="button" className="field__toggle" aria-expanded={open} onClick={() => onToggle(!open)}>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span> {HANGOUT.Many}{catchUps && ` · ${list.length}`}
        </button>
        {!readOnly && editing !== "new" && (
          <button ref={add} type="button" className="link-button catch-ups__add" onClick={() => setEditing("new")}>Add event</button>
        )}
      </span>
      {(open || editing === "new") && (
        <div className="catch-ups">
          {open && list.length === 0 && editing !== "new" && (
            <span className="muted field__hint">{catchUps ? `None yet. Time together in person counts toward closeness; add a ${HANGOUT.one} or a call with Add event.` : "Loading…"}</span>
          )}
          {open && shown.length > 0 && (
            <ul>
              {shown.map((catchUp, index) => editing === catchUp.id
                ? <li key={catchUp.id}><EventForm start={{ kind: "hangout", id: catchUp.id, hangout: catchUp }} onDone={done} /></li>
                : <CatchUpRow
                  key={catchUp.id}
                  catchUp={catchUp}
                  personId={person.id}
                  onOpenPerson={onOpenPerson}
                  onEdit={() => setEditing(catchUp.id)}
                  onDelete={(from) => {
                    // Once it is gone: the row in its place, else the one before, else the heading.
                    refocus.after(() => editOf(rows()[index] ?? rows()[index - 1]), from);
                    void removeCatchUp(catchUp);
                  }}
                />)}
            </ul>
          )}
          {open && list.length > FIRST && (
            <button type="button" className="link-button" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>
          )}
          {editing === "new" && <EventForm start={newEvent(person)} onDone={done} />}
        </div>
      )}
    </div>
  );
}

/**
 * One hangout: how long and when, who else was there ("+20 others" after them for the unnamed), its note (hidden with
 * the names, as notes are), Edit and Delete (`onDelete`, with the Delete pressed).
 */
function CatchUpRow({ catchUp, personId, onOpenPerson, onEdit, onDelete }: {
  catchUp: CatchUp;
  personId: number;
  onOpenPerson: (id: number) => void;
  onEdit: () => void;
  onDelete: (from: Element) => void;
}) {
  const names = useNames();
  const readOnly = useReadOnly();
  return (
    <li className="catch-ups__row" data-catch-up={catchUp.id}>
      <span className="catch-ups__what">
        <strong>{catchUpTitle(catchUp.hours, catchUpDayCount(catchUp))}</strong> · {catchUpWhen(catchUp.day, catchUp.trip?.lastDay)}
        {catchUp.time && `, ${timeLabel(catchUp.time)}`}{catchUp.trip && ` to ${timeLabel(catchUp.trip.endTime)}`}
      </span>
      <CatchUpWith catchUp={catchUp} personId={personId} onOpenPerson={onOpenPerson} />
      {catchUp.note && (names.hidden ? <span className="muted">Note hidden</span> : <span className="catch-ups__note">{catchUp.note}</span>)}
      {!readOnly && (
        <span className="catch-ups__actions">
          <button type="button" className="link-button catch-ups__edit" onClick={onEdit}>Edit</button>
          <button type="button" className="link-button catch-ups__delete" onClick={(e) => onDelete(e.currentTarget)}>Delete</button>
        </span>
      )}
    </li>
  );
}

/**
 * Who else was at a hangout than `personId`: "with Bea and Cy +20 others", each name a button that opens them when
 * `onOpenPerson` is given, else plain; nothing when they were alone.
 */
function CatchUpWith({ catchUp, personId, onOpenPerson }: { catchUp: CatchUp; personId: number; onOpenPerson?: (id: number) => void }) {
  const names = useNames();
  const others = catchUp.people.filter((p) => p.id !== personId);
  const unnamed = othersLabel(catchUp.others);
  const own = involvementLabel(catchUp.people.find((p) => p.id === personId)?.involvement ?? INVOLVEMENT_FULL);
  if (others.length === 0 && !unnamed && !own) return null;
  return (
    <span className="catch-ups__with muted">
      {own && <span title={INVOLVEMENT_TITLE}>{own}{others.length > 0 || unnamed ? ", " : ""}</span>}
      {others.length > 0 && "with "}
      {others.map((other, i) => (
        <span key={other.id}>
          {i > 0 && (i === others.length - 1 ? " and " : ", ")}
          {onOpenPerson ? (
            <button type="button" className="link-button" title="Open their panel" onClick={() => onOpenPerson(other.id)}>
              <Name text={names.label(other).primary} />
            </button>
          ) : <Name text={names.label(other).primary} />}
          {other.involvement < INVOLVEMENT_FULL && <span title={INVOLVEMENT_TITLE}> ({involvementLabel(other.involvement)})</span>}
        </span>
      ))}
      {unnamed && `${others.length > 0 ? " " : ""}${unnamed}`}
    </span>
  );
}

/** An event in the chat, opened in place as the form: whether it is, and opening and closing it, the focus going back to its bubble. */
function useOpenInPlace() {
  const [editing, setEditing] = useState(false);
  const refocus = useRefocus();
  const bubble = useRef<HTMLButtonElement>(null);
  const done = () => {
    refocus.after(() => bubble.current);
    setEditing(false);
  };
  return { editing, open: () => setEditing(true), done, bubble };
}

/**
 * A hangout in `personId`'s chat, at its time or the start of its day: "Hangout · 7:30 pm · 3 hours" ("Hangout ·
 * 3 hours" without a time; a trip where it began, "Hangout · 6:00 pm ·
 * 24 hours over 3 days · until 6 Oct 2026, 2:00 pm"), who else was there, and its note's
 * first line (hidden with the names). A click opens the form in its place, with Delete; on a read-only page it only shows.
 */
export function ChatCatchUp({ catchUp, personId }: { catchUp: CatchUp; personId: number }) {
  const { editing, open, done, bubble } = useOpenInPlace();
  const readOnly = useReadOnly();
  const names = useNames();
  if (editing) {
    return (
      <div className="message message--catch-up message--editing">
        <EventForm start={{ kind: "hangout", id: catchUp.id, hangout: catchUp }} onDone={done} onDelete={() => removeCatchUp(catchUp)} />
      </div>
    );
  }
  const note = catchUp.note.split("\n")[0];
  const body = (
    <>
      <span className="message__catch-up-what">
        <strong>{HANGOUT.One}</strong>{catchUp.time && ` · ${timeLabel(catchUp.time)}`} · {catchUpTitle(catchUp.hours, catchUpDayCount(catchUp))}
        {catchUp.trip && ` · until ${catchUpWhen(catchUp.trip.lastDay)}, ${timeLabel(catchUp.trip.endTime)}`}
      </span>
      <CatchUpWith catchUp={catchUp} personId={personId} />
      {note && (names.hidden ? <span className="muted">Note hidden</span> : <span className="message__catch-up-note">{note}</span>)}
    </>
  );
  return (
    <div className="message message--catch-up">
      {readOnly ? <div className="message__body">{body}</div> : (
        <button ref={bubble} type="button" className="message__body message__catch-up-open" title={`Change this ${HANGOUT.one}`} onClick={open}>{body}</button>
      )}
    </div>
  );
}

/**
 * A call you logged, in its person's chat at its time: "Call · 7:30 pm · 25 min", its platform's chip beside
 * (its account's, as an imported call's: Messenger, FaceTime), how many others were on it when you logged it with
 * several ("with 2 others"), "you logged it", and its note's first line (hidden with the names). A click loads everyone on it and opens the form on Call in its
 * place, with Delete, both for the whole call; on a read-only page it only shows.
 */
export function ChatLoggedCall({ call }: { call: PersonCall }) {
  const { editing, open, done, bubble } = useOpenInPlace();
  const readOnly = useReadOnly();
  const names = useNames();
  const group = useArchive(() => archiveApi.loggedCall(call.id), [call.id], { enabled: editing, follow: false });
  if (editing) {
    return (
      <div className="message message--catch-up message--editing">
        {group.data
          ? <EventForm start={{ kind: "call", id: call.id, call: callDraftOf(group.data, call.others) }} onDone={done} onDelete={() => removeCall(call)} />
          : <p className="muted">{group.error ?? "Loading the call…"}</p>}
      </div>
    );
  }
  const others = call.people - 1;
  const body = (
    <>
      <span className="message__catch-up-what"><strong>Call</strong>{call.untimed ? "" : ` · ${timeLabel(timeOfDay(call.at))}`} · {callDuration(call.durationSeconds)}</span>
      <span className="muted">
        <span className="platform-badge">{callPlatformName(call.platform)}</span>
        {others > 0 && ` · with ${others} ${others === 1 ? "other" : "others"}`}
        {call.involvement < INVOLVEMENT_FULL && <span title={INVOLVEMENT_TITLE}> · {involvementLabel(call.involvement)}</span>} · you logged it
      </span>
      <CallNoteLine note={call.note} hidden={names.hidden} />
    </>
  );
  return (
    <div className="message message--catch-up message--logged-call">
      {readOnly ? <div className="message__body">{body}</div> : (
        <button ref={bubble} type="button" className="message__body message__catch-up-open" title="Change this call" onClick={open}>{body}</button>
      )}
    </div>
  );
}

/** A call's note's first line, in the chat as a hangout's is: hidden with the names (No name except…); nothing for none. */
export function CallNoteLine({ note, hidden }: { note: string; hidden: boolean }) {
  const line = note.split("\n")[0];
  if (!line) return null;
  return hidden ? <span className="muted message__call-note">Note hidden</span> : <span className="message__catch-up-note message__call-note" title={note}>{line}</span>;
}

/**
 * "+ event" on a day of `person`'s chat: Add event's form for one with them on that day, under the day's heading, the
 * focus going back to "+ event" as it closes. Nothing on a read-only page or a day still to come.
 */
export function NewChatEvent({ person, day }: { person: GroupPerson; day: string }) {
  const { editing: adding, open, done, bubble: button } = useOpenInPlace();
  const readOnly = useReadOnly();
  if (readOnly || day > dayKey(Date.now())) return null;
  if (!adding) {
    return <button ref={button} type="button" className="link-button timeline__add-catch-up" title="Add a call or a hangout on this day" onClick={open}>+ event</button>;
  }
  return (
    <div className="message message--catch-up message--editing">
      <EventForm start={newEvent(person, day)} onDone={done} />
    </div>
  );
}
