// Another app's call record in the chat (Message in Timeline.tsx): what it was ("Call · 25 min"), and the first line
// of your note on it (hidden with the names). One in a one-to-one chat whose app does not say how long it was may be
// given its length in whole minutes ("Add length"), which then counts as a call that long, or said to have had no
// answer ("No answer"), which then reads and counts as a missed call; your own length may be changed or taken away
// again, and your No answer taken away (as may a No set in Events' Calls table). An app's own length is never changed.
//
// The minutes are the seam's NumberField (sdk/page.ts), in an inline form: Enter saves, Escape anywhere in the form
// puts it away (the key goes no further, so the person panel stays open). The focus is never dropped: every way out of
// the form (Save, Remove, Cancel, Escape), and No answer or Remove taking their own line away, hands it to the line's
// first button ("Add length", "Edit", "Remove"), or to the line itself when it has none left; a button stays a stop,
// aria-disabled, while its change is saved.

import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { NumberField, useRefocus } from "life-archive/sdk/page.ts";
import type { CallAnswer, TimelineMessage } from "./archive.ts";
import type { CallRecordState } from "./callRecords.ts";
import { CALL_LENGTH_MOST_MINUTES, messageCallLabel } from "./calls.ts";
import { CallNoteLine } from "./CatchUps.tsx";
import { catchUpWhen } from "./catchUps.ts";
import { saveCallAnswered, saveCallLength } from "./changeChip.ts";
import { offers } from "./contract/handshake.ts";
import { reportError } from "./errors.ts";
import { useNames } from "./names.ts";
import { useReadOnly } from "./readOnly.ts";
import { dayKey } from "./time.ts";

export function CallRecord({ message, record }: { message: TimelineMessage; record: CallRecordState }) {
  const readOnly = useReadOnly();
  const names = useNames();
  const refocus = useRefocus();
  /** The form's minutes while it is open (null while its box is empty); undefined while it is closed. */
  const [minutes, setMinutes] = useState<number | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  /** The record's line: its first button takes the focus back, or the line itself when it has none. */
  const line = useRef<HTMLParagraphElement>(null);
  const backToLine = () => line.current?.querySelector<HTMLElement>("button") ?? line.current;
  const length = { callSeconds: record.callSeconds, callLengthGiven: record.callLengthGiven };
  // Missed as you said: no length of yours, whatever its app's own.
  const missedByYou = record.callAnswer === "missed";
  const label = messageCallLabel({ callSeconds: missedByYou ? 0 : length.callSeconds, fromSelf: message.fromSelf });
  const note = <CallNoteLine note={record.callNote} hidden={names.hidden} />;
  const editable = !readOnly && offers("edit.calls") && message.conversation.type === "direct"
    && (missedByYou || length.callSeconds === null || length.callLengthGiven);
  if (!editable) return <><p ref={line} tabIndex={-1}>{label}</p>{note}</>;
  const day = catchUpWhen(dayKey(message.sentAt));
  /** Saves a change, its button (`from`) handing the focus to the line once what it showed has gone. */
  const run = async (change: () => Promise<unknown>, from: Element) => {
    if (saving) return;
    refocus.after(backToLine, from);
    setSaving(true);
    try {
      await change();
      setMinutes(undefined);
    } catch (error) {
      reportError(error);
    } finally {
      setSaving(false);
    }
  };
  const save = (value: number | null, from: Element) => run(() => saveCallLength(message.id, day, length, value), from);
  const answer = (value: CallAnswer, from: Element) =>
    run(() => saveCallAnswered({ kind: "record", id: message.id }, day, value, { ...length, callAnswer: record.callAnswer }), from);
  /** Puts the form away, the focus going back to the line's first button. */
  const close = (from: Element | null) => {
    refocus.after(backToLine, from);
    setMinutes(undefined);
  };
  /** A button saving a change: it stays a stop while it saves (aria-disabled), and does nothing then. */
  const busy = { "aria-disabled": saving || undefined };
  if (missedByYou) {
    // Taking yours away is saying what its app says (its own length, as a missed call keeps none of yours).
    const itsApps: CallAnswer = length.callSeconds === null ? "unknown" : length.callSeconds > 0 ? "answered" : "missed";
    return (
      <>
        <p ref={line} tabIndex={-1}>
          {label}
          <span className="muted" title="You said it had no answer"> (yours)</span>{" "}
          <button type="button" className="link-button message__call-length" {...busy} title="Take your No answer away"
            onClick={(event) => void answer(itsApps, event.currentTarget)}>
            Remove
          </button>
        </p>
        {note}
      </>
    );
  }
  if (minutes === undefined) {
    return (
      <>
        <p ref={line} tabIndex={-1}>
          {label}
          {length.callLengthGiven && <span className="muted" title="The length you gave it"> (yours)</span>}{" "}
          <button type="button" className="link-button message__call-length"
            onClick={() => setMinutes(length.callSeconds === null ? null : Math.round(length.callSeconds / 60))}>
            {length.callSeconds === null ? "Add length" : "Edit"}
          </button>
          {length.callSeconds === null && (
            <>
              {" ·"}
              <button type="button" className="link-button message__call-length" {...busy} title="Say it was not answered"
                onClick={(event) => void answer("missed", event.currentTarget)}>
                No answer
              </button>
            </>
          )}
        </p>
        {note}
      </>
    );
  }
  const valid = minutes !== null && Number.isInteger(minutes) && minutes >= 1 && minutes <= CALL_LENGTH_MOST_MINUTES;
  const pressed = (event: MouseEvent<HTMLButtonElement>) => event.currentTarget;
  return (
    <form className="message__call-form"
      onSubmit={(event) => {
        event.preventDefault();
        // What holds the focus as it goes: the field (Enter) or Save; Save itself when a press took the focus from both (Safari).
        const form = event.currentTarget;
        const from = form.contains(document.activeElement) ? document.activeElement! : ((event.nativeEvent as SubmitEvent).submitter ?? form);
        if (valid) void save(minutes, from);
      }}
      // Escape on a button of the form (the field's own is the NumberField's) puts it away, and goes no further.
      onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        close(event.target as Element);
      }}>
      {/* A span, not a label as before: the field is a group of its own (its box and its unit), which a label may not
          hold; the field is named "Minutes" itself. */}
      <span className="message__call-minutes">
        Call ·{" "}
        <NumberField label="Minutes" unit="min" part="call-minutes" value={minutes} step={1} min={1} max={CALL_LENGTH_MOST_MINUTES} focus
          onInput={setMinutes} onEscape={() => close(document.activeElement)} />
      </span>
      <button type="submit" className="link-button" disabled={!valid} {...busy}>Save</button>
      {length.callLengthGiven && <button type="button" className="link-button" {...busy} onClick={(event) => void save(null, pressed(event))}>Remove</button>}
      <button type="button" className="link-button" {...busy} onClick={(event) => {
        if (!saving) close(pressed(event));
      }}>Cancel</button>
    </form>
  );
}
