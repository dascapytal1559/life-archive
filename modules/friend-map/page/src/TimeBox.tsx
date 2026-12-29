// The time box of Add event's form (EventForm.tsx): the hour, the minutes and am or pm, on pm to start, so typing 7 30
// says 7:30 pm (a browser's time box cannot start on pm without a whole time). The hour alone is on the hour; with both
// boxes empty there is no time. `time` (HH:MM, or "") is kept to what it says: anything it cannot say a time from is no
// time, and the boxes' own checks stop the form going in with it. Typing a or p sets am or pm, ":" moves to the minutes,
// as does a whole hour; Backspace in empty minutes goes back to the hour. Built by hand on purpose: its pm-first rule is
// the page's own (UI SDK's time input has none).

import { useRef, useState, type KeyboardEvent } from "react";
import { partsTime, timeParts, type TimeParts } from "./time.ts";

export function TimeBox({ label, time, setTime, required }: { label: string; time: string; setTime: (time: string) => void; required: boolean }) {
  const [parts, setParts] = useState(() => timeParts(time));
  // A time set from outside ("No time") shows as it is.
  if ((partsTime(parts) ?? "") !== time) setParts(timeParts(time));
  const hourRef = useRef<HTMLInputElement>(null);
  const minuteRef = useRef<HTMLInputElement>(null);
  const set = (change: Partial<TimeParts>) => {
    const next = { ...parts, ...change };
    setParts(next);
    setTime(partsTime(next) ?? "");
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    const key = e.key.toLowerCase();
    if (key === "a" || key === "p") set({ pm: key === "p" });
    else if (key === ":" && e.currentTarget === hourRef.current) minuteRef.current?.focus();
    else if (key === "backspace" && e.currentTarget === minuteRef.current && !parts.minute) hourRef.current?.focus();
    else return;
    e.preventDefault();
  };
  const digits = (text: string) => text.replace(/\D/g, "").slice(0, 2);
  return (
    <div className="time-box" role="group" aria-label={label}>
      <input
        ref={hourRef}
        className="time-box__part"
        inputMode="numeric"
        aria-label="Hour"
        placeholder="--"
        maxLength={2}
        pattern="0?[1-9]|1[0-2]"
        required={required || parts.minute !== ""}
        value={parts.hour}
        onKeyDown={keys}
        onChange={(e) => {
          const hour = digits(e.target.value);
          set({ hour });
          if (hour.length === 2 || Number(hour) > 1) minuteRef.current?.focus();
        }}
      />
      <span aria-hidden>:</span>
      <input
        ref={minuteRef}
        className="time-box__part"
        inputMode="numeric"
        aria-label="Minutes"
        placeholder="--"
        maxLength={2}
        pattern="[0-5]?[0-9]"
        value={parts.minute}
        onKeyDown={keys}
        onChange={(e) => set({ minute: digits(e.target.value) })}
      />
      <button
        type="button"
        className="time-box__half"
        title="am or pm: click, or type a or p"
        onClick={() => set({ pm: !parts.pm })}
        onKeyDown={(e) => {
          const key = e.key.toLowerCase();
          if (key === "arrowup" || key === "arrowdown") set({ pm: !parts.pm });
          else if (key === "a" || key === "p") set({ pm: key === "p" });
          else return;
          e.preventDefault();
        }}
      >
        {parts.pm ? "PM" : "AM"}
      </button>
    </div>
  );
}
