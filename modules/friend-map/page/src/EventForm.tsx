// Add event's form, or the form to change a hangout or a logged call (`start`, eventDrafts.ts's EventStart). At its top
// the kinds (Call | Hangout; Message too once MESSAGE_EVENTS in eventWords.ts is on), one of a few (the seam's
// Segmented: one Tab stop, the arrows choosing). Changing one, the other kind makes it that (its fields filled from it
// by hangoutOfCall or callOfHangout, Save as call or Save as hangout putting it in the old one's place as one change,
// and no Delete meanwhile); the form and its kinds stay as the kind's fields below change, so the focus stays on the
// kind chosen. For a hangout: its date (no later than today), when it started (or none), how many hours (above 0, at
// most HOURS_MOST), or with Several days ticked (a trip, tripOf) when it started and ended, each a date and a time, and
// each day's private hours (PRIVATE_FROM to PRIVATE_TO to start), its days and time together said under them
// (tripHours); who was there (EventPeople.tsx), how many more were there unnamed (the "+ others" box) and a note. For a
// call: its date and the time it started, how long it lasted (25 minutes, or 1:30), who was on it, each also saying what
// it was on with them, and a note. The date and time carry over when the kind is changed. With `onDelete`, Delete too.
//
// The focus: the form takes it as it opens (on its kinds), since what opened it (Add event, a bubble in the chat, Edit)
// is gone or hidden while it is open; whoever opened it hands it back as it closes (CatchUps.tsx). Save and Delete are
// only said to be unavailable while saving (aria-disabled), so a press on one keeps the focus on it. Escape anywhere in
// it cancels it, and goes no further (the person panel's own Escape does not hear it), unless something inside takes
// it first (the box to add someone closing its list, a call chip's choices closing).

import { useEffect, useId, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { NumberField, Segmented, useRefocus } from "life-archive/sdk/page.ts";
import type { CatchUpInput, GroupPerson, ManualCallInput } from "./archive.ts";
import { CALL_LENGTH_MOST_MINUTES, parseCallLength } from "./calls.ts";
import { catchUpDayCount, dayAfter, daysLabel, hoursLabel, HOURS_MOST, INVOLVEMENT_FULL, OTHERS_MOST, othersLabel, PRIVATE_FROM, PRIVATE_TO, tripHours } from "./catchUps.ts";
import { callInput, callOfHangout, choosingCallOn, hangoutOfCall, tripOf, withCallPerson, type CallDraft, type EventStart, type HangoutDraft } from "./eventDrafts.ts";
import { CallOnPanel, CallPersonChip, PeoplePicker } from "./EventPeople.tsx";
import { convertToCall, convertToCatchUp, saveCall, saveCatchUp } from "./eventSaves.ts";
import { EVENT_KIND_NAMES, HANGOUT, SHOWN_EVENT_KINDS, type EventKind } from "./eventWords.ts";
import { TimeBox } from "./TimeBox.tsx";
import { dayKey } from "./time.ts";

/** The kinds' part name: the page draws them (calls.css), and the form finds the kind chosen by it. */
const KINDS_PART = "event-kind";

export function EventForm({ start, onDone, onDelete }: {
  start: EventStart;
  /** The form is done (saved, deleted or cancelled): whoever opened it closes it, and hands the focus back. */
  onDone: () => void;
  /** Deletes the hangout or call being changed, offered beside Cancel; true once it is gone. */
  onDelete?: () => Promise<boolean>;
}) {
  const [kind, setKind] = useState<EventKind>(start.kind);
  // Each kind's fields: a new event's own, or the one being changed and the other kind made from it.
  const call = "call" in start ? start.call : callOfHangout(start.hangout);
  const hangout = "hangout" in start ? start.hangout : hangoutOfCall(start.call);
  // The date and time, shared by the kinds so they carry over (empty time for none).
  const first = start.kind === "call" ? call : hangout;
  const [day, setDay] = useState(first.day);
  const [time, setTime] = useState(first.time ?? "");
  const [saving, setSaving] = useState(false);
  /** What Enter or Save does: the kind's fields say (they know whether it is whole, and how to save it). */
  const submit = useRef<() => void>(() => {});
  const form = useRef<HTMLFormElement>(null);
  const changing = start.id !== undefined;
  const converting = changing && kind !== start.kind;
  // Opened, it takes the focus, on its kinds (the kind chosen).
  useEffect(() => {
    form.current?.querySelector<HTMLElement>(`[data-part="${KINDS_PART}"] [data-checked]`)?.focus();
  }, []);
  const run = async (work: () => Promise<boolean>) => {
    if (saving) return;
    setSaving(true);
    const done = await work();
    setSaving(false);
    if (done) onDone();
  };
  const actions = (valid: boolean) => (
    <div className="catch-up-form__actions">
      <button type="submit" className="button button--primary" disabled={!valid} aria-disabled={saving || undefined}>
        {!changing ? `Add ${EVENT_KIND_NAMES[kind].toLowerCase()}` : converting ? `Save as ${EVENT_KIND_NAMES[kind].toLowerCase()}` : "Save"}
      </button>
      <button type="button" className="link-button" onClick={onDone}>Cancel</button>
      {onDelete && !converting && (
        <button type="button" className="link-button catch-ups__delete" aria-disabled={saving || undefined} onClick={() => void run(onDelete)}>Delete</button>
      )}
    </div>
  );
  const label = !changing ? "Add event" : `Change this ${start.kind === "call" ? "call" : HANGOUT.one}`;
  const shared: Shared = { day, setDay, time, setTime, actions, run, submit };
  let fields: ReactNode;
  if (kind === "call") {
    const save = (input: ManualCallInput) => !changing ? saveCall(input) : start.kind === "call" ? saveCall(input, start.id) : convertToCall(start.id, input);
    // A trip's days have no place on a call: said, so it is no surprise they go. Its unnamed others stay on it, as said.
    const dropped = !converting ? null : [
      ...(hangout.others > 0 ? [`The ${othersLabel(hangout.others).slice(1)} unnamed at the ${HANGOUT.one} stay on the call.`] : []),
      ...(hangout.trip ? [`A call is on one day: the trip's days after its first are not kept.`] : []),
    ].join(" ") || null;
    fields = <CallFields key="call" draft={call} save={save} dropped={dropped} {...shared} />;
  } else {
    const save = (input: CatchUpInput) => !changing ? saveCatchUp(input) : start.kind === "hangout" ? saveCatchUp(input, start.id) : convertToCatchUp(start.id, input);
    fields = <HangoutFields key="hangout" draft={hangout} save={save} {...shared} />;
  }
  return (
    <form
      ref={form}
      className="catch-up-form"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        submit.current();
      }}
      onKeyDown={(e) => {
        // An Escape something inside used is its own; so is one on something whose list is open (the box to add
        // someone), which the library hears on the document after this, to close the list: stopped here, it would
        // never hear it.
        if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element).getAttribute("aria-expanded") === "true") return;
        e.preventDefault();
        e.stopPropagation();
        onDone();
      }}
    >
      <Segmented
        label={changing ? "What kind of event: the other makes it one" : "What kind of event"}
        part={KINDS_PART}
        segments={SHOWN_EVENT_KINDS.filter((option) => !changing || option !== "message").map((option) => ({
          key: option,
          label: EVENT_KIND_NAMES[option],
          title: changing && option !== start.kind ? `Make it a ${EVENT_KIND_NAMES[option].toLowerCase()}` : undefined,
        }))}
        chosen={kind}
        onChoose={(next) => setKind(next as EventKind)}
      />
      {fields}
    </form>
  );
}

interface Shared {
  day: string;
  setDay: (day: string) => void;
  time: string;
  setTime: (time: string) => void;
  actions: (valid: boolean) => ReactNode;
  run: (work: () => Promise<boolean>) => Promise<void>;
  /** Where the kind's fields put what Enter or Save does now. */
  submit: MutableRefObject<() => void>;
}

/** The kind's fields say what Enter or Save does, as they are now: saves when `valid`, else nothing. */
function useSubmit(submit: MutableRefObject<() => void>, valid: boolean, run: Shared["run"], save: () => Promise<boolean>) {
  useLayoutEffect(() => {
    submit.current = () => {
      if (valid) void run(save);
    };
  });
}

/**
 * The date, and the time it started: optional with `optionalTime` ("No time" takes one off, the focus going on to the
 * hour), else needed. For a trip (`trip`), its start: "Started", and the time needed.
 */
function When({ day, setDay, time, setTime, optionalTime, trip = false, children }: Pick<Shared, "day" | "setDay" | "time" | "setTime"> & { optionalTime: boolean; trip?: boolean; children?: ReactNode }) {
  const today = dayKey(Date.now());
  const refocus = useRefocus();
  const timeField = useRef<HTMLDivElement>(null);
  return (
    <div className={`catch-up-form__when${optionalTime ? "" : " catch-up-form__when--call"}${trip ? " catch-up-form__when--trip" : ""}`}>
      <label>
        <span>{trip ? "Started" : "Date"}</span>
        <input type="date" value={day} max={today} required onChange={(e) => setDay(e.target.value)} />
      </label>
      {/* Not a label, which would hand a click on "Time" to the No time button. */}
      <div className="catch-up-form__time" ref={timeField}>
        <span>
          Time
          {optionalTime && time && (
            <button
              type="button"
              className="link-button catch-up-form__no-time"
              title="It sits at the start of its day"
              onClick={(e) => {
                refocus.after(() => timeField.current?.querySelector<HTMLElement>(".time-box input"), e.currentTarget);
                setTime("");
              }}
            >
              No time
            </button>
          )}
        </span>
        <TimeBox label={optionalTime ? "Time it started (if you like)" : "Time it started"} time={time} setTime={setTime} required={!optionalTime} />
      </div>
      {children}
    </div>
  );
}

function HangoutFields({ draft, save: saveIt, day, setDay, time, setTime, actions, run, submit }: Shared & { draft: HangoutDraft; save: (input: CatchUpInput) => Promise<boolean> }) {
  // As typed (null while empty); the server checks it too.
  const [hours, setHours] = useState<number | null>(draft.hours);
  const [note, setNote] = useState(draft.note);
  const noteId = useId();
  const [people, setPeople] = useState<GroupPerson[]>(draft.people);
  // How involved those at it below 100 were, kept as they were (and carried from a call it is made from).
  const below = Object.fromEntries(draft.people.filter((p) => p.involvement < INVOLVEMENT_FULL && people.some((q) => q.id === p.id)).map((p) => [p.id, p.involvement]));
  // As typed; empty is none.
  const [others, setOthers] = useState<number | null>(draft.others);
  const othersCount = others ?? 0;
  // A trip: whether it is one, when it ended, and each day's private hours, as given ("" for a time not yet given).
  const [severalDays, setSeveralDays] = useState(draft.trip !== null);
  const [lastDay, setLastDay] = useState(draft.trip?.lastDay ?? "");
  const [endTime, setEndTime] = useState(draft.trip?.endTime ?? "");
  const [privateFrom, setPrivateFrom] = useState(draft.trip?.privateFrom ?? PRIVATE_FROM);
  const [privateTo, setPrivateTo] = useState(draft.trip?.privateTo ?? PRIVATE_TO);
  const trip = severalDays ? tripOf(day, time, { lastDay, endTime, privateFrom, privateTo }) : null;
  const together = trip ? tripHours(day, time, trip) : 0;
  const valid = people.length > 0 && !!day && (severalDays ? together > 0 : hours !== null && hours > 0 && hours <= HOURS_MOST)
    && Number.isInteger(othersCount) && othersCount >= 0 && othersCount <= OTHERS_MOST;
  const save = () => saveIt({
    day, time: time || null, trip, hours: trip ? together : hours!, note, personIds: people.map((p) => p.id), others: othersCount,
    ...(Object.keys(below).length > 0 ? { involvement: below } : {}),
  });
  useSubmit(submit, valid, run, save);
  return (
    <>
      <label className="catch-up-form__several" title="A trip away together: from when it started to when it ended, less each day's private hours">
        <input type="checkbox" checked={severalDays} onChange={(e) => setSeveralDays(e.target.checked)} />
        <span>Several days</span>
      </label>
      {severalDays ? (
        <>
          <When day={day} setDay={setDay} time={time} setTime={setTime} optionalTime={false} trip />
          <div className="catch-up-form__when catch-up-form__when--call catch-up-form__when--trip">
            <label>
              <span>Ended</span>
              <input type="date" value={lastDay} min={day ? dayAfter(day) : undefined} max={dayKey(Date.now())} required onChange={(e) => setLastDay(e.target.value)} />
            </label>
            <div className="catch-up-form__time">
              <span>Time</span>
              <TimeBox label="Time it ended" time={endTime} setTime={setEndTime} required />
            </div>
          </div>
          <div className="catch-up-form__private" title="Hours each day you kept to yourself (asleep, time alone): the rest of the trip counts as time together">
            <span>Private each day</span>
            <div className="catch-up-form__private-times">
              <TimeBox label="Private from" time={privateFrom} setTime={setPrivateFrom} required />
              <span>to</span>
              <TimeBox label="Private until" time={privateTo} setTime={setPrivateTo} required />
            </div>
          </div>
          <p className="catch-up-form__trip muted">
            {!trip ? "When it ended: a day after it started, no later than today, and a time"
              : together > 0 ? `${daysLabel(catchUpDayCount({ day, trip }))}, ${hoursLabel(together)} together`
              : "No time together outside the private hours"}
          </p>
        </>
      ) : (
        <When day={day} setDay={setDay} time={time} setTime={setTime} optionalTime>
          <label>
            <span>Hours</span>
            <NumberField label="Hours" part="event-number" value={hours} step={1} min={0.01} max={HOURS_MOST} onInput={setHours} />
          </label>
        </When>
      )}
      <PeoplePicker people={people} setPeople={setPeople} what={HANGOUT.one}>
        <label className="catch-up-form__others" title="How many more were there that you do not name: they take a share of its worth">
          <span aria-hidden>+</span>
          <NumberField label="Others there, unnamed" part="event-number" value={others} step={1} min={0} max={OTHERS_MOST} onInput={setOthers} />
          <span aria-hidden>others</span>
        </label>
      </PeoplePicker>
      <div className="catch-up-form__note">
        <label htmlFor={noteId}>Note <span className="muted">(if you like)</span></label>
        <input id={noteId} value={note} placeholder="Dinner, a wedding" onChange={(e) => setNote(e.target.value)} />
      </div>
      {actions(valid)}
    </>
  );
}

function CallFields({ draft: start, save: saveIt, dropped, day, setDay, time, setTime, actions, run, submit }: Shared & {
  draft: CallDraft;
  save: (input: ManualCallInput) => Promise<boolean>;
  /** What becomes of what the hangout it is made from has that the call shows no field for, said under its people; null for nothing. */
  dropped: string | null;
}) {
  const [draft, setDraft] = useState<CallDraft>(start);
  // Whose chip is open, choosing what the call was on with them: someone just put on it opens on theirs.
  const [open, setOpen] = useState<number | null>(null);
  const input = callInput({ ...draft, day, time });
  const minutes = parseCallLength(draft.length);
  useSubmit(submit, input !== null, run, () => saveIt(input!));
  const opened = draft.people.find((p) => p.person.id === open);
  const noteId = useId();
  const panelId = useId();
  const refocus = useRefocus();
  /** Each chip's ▾, by whose it is: the focus comes back to it as its choices close. */
  const toggles = useRef(new Map<number, HTMLElement>());
  /** Closes the open chip's choices (a choice made, or Escape), the focus going back to its ▾. */
  const close = (personId: number) => {
    refocus.after(() => toggles.current.get(personId));
    setOpen(null);
  };

  return (
    <>
      <When day={day} setDay={setDay} time={time} setTime={setTime} optionalTime={false}>
        <label title="Whole minutes (25), or hours and minutes (1:30)">
          <span>Length</span>
          <input
            inputMode="numeric"
            aria-label="How long it lasted: minutes, or h:mm"
            placeholder="25, 1:30"
            value={draft.length}
            required
            aria-invalid={draft.length.trim() !== "" && (minutes === null || minutes > CALL_LENGTH_MOST_MINUTES)}
            onChange={(e) => setDraft({ ...draft, length: e.target.value })}
          />
        </label>
      </When>
      <PeoplePicker
        people={draft.people.map((p) => p.person)}
        setPeople={(people) => {
          setDraft({ ...draft, people: draft.people.filter((p) => people.some((q) => q.id === p.person.id)) });
          if (!people.some((p) => p.id === open)) setOpen(null);
        }}
        onAdd={(person) => {
          setDraft(withCallPerson(draft, person));
          setOpen(person.id);
        }}
        what="call"
        chip={(person, takeOff) => {
          const pick = draft.people.find((p) => p.person.id === person.id)!;
          return <CallPersonChip
            key={person.id}
            pick={pick}
            open={open === person.id}
            panel={panelId}
            onToggle={() => setOpen(open === person.id ? null : person.id)}
            onUsual={(on) => setDraft((now) => choosingCallOn(now, person.id, on))}
            onRemove={takeOff}
            toggleRef={(element) => {
              if (element) toggles.current.set(person.id, element);
              else toggles.current.delete(person.id);
            }}
          />;
        }}
        under={opened && (
          <CallOnPanel
            key={opened.person.id}
            id={panelId}
            pick={opened}
            onChoose={(on) => {
              setDraft((now) => choosingCallOn(now, opened.person.id, on));
              close(opened.person.id);
            }}
            onClose={() => close(opened.person.id)}
          />
        )}
      />
      {dropped && <p className="muted catch-up-form__dropped">{dropped}</p>}
      <div className="catch-up-form__note">
        <label htmlFor={noteId}>Note <span className="muted">(if you like)</span></label>
        <input id={noteId} value={draft.note} placeholder="What you talked about" onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
      </div>
      {actions(input !== null)}
    </>
  );
}
