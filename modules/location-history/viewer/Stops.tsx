// A walk's stops and where each was (viewer.tsx's `alongside`), under the walk's fields in the Workouts drawer, at a desk:
// each with its name and what named it, and the places about it to pick its name from, his own words for one, or that it
// was at no place with a name. He names a place once: every other stop there takes the name (server/stopNames.ts). On a
// phone, and in the demo, nothing is drawn here, as the drawer's own fields say each stop with its name.

import { useEffect, useRef, useState } from "react";
import { Button, getUrl, IN_DEMO, timeText, useNarrow, useRefocus, type AlongsideEntryAt } from "life-archive/sdk/viewer.ts";
import { LOCATION_HISTORY, STOP_NAME_MAX, STOPS_API, stopsUrl, type StopFacts, type StopsAnswer } from "../wire.ts";
import "./stops.css";

/** The module whose rows the walks are, as workouts. */
const EXERCISE = "exercise";

/** Sends his word on a stop to the route `step`, answering the walk's stops now, or why not. */
async function post(step: string, body: unknown): Promise<StopsAnswer> {
  const res = await fetch(`${STOPS_API}${step}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json()) as StopsAnswer & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? `the archive answered ${res.status}`);
  return answer;
}

/** When a stop was, as the drawer's own field says it: "8:02 pm, 14 min". */
const whenText = ({ from, to }: StopFacts): string => {
  const [start, end] = [Math.round(from / 60_000), Math.round(to / 60_000)];
  return `${timeText(start * 60_000)}, ${end - start} min`;
};

/** What named a stop, in words. */
function saidText({ named, by }: StopFacts): string | null {
  if (by === "him") return named === null ? "No place, you said" : "You said so";
  if (by === "before") return named === null ? "No place, as you said of another stop here" : "As you named another stop here";
  if (by === "places") return "From the places list kept on this Mac";
  return named === null ? "No name yet" : null;
}

/** The places about a stop to pick from, and a field for his own words. */
function Picker({ stop, onName, onCancel }: { stop: StopFacts; onName: (name: string | null, from: Element) => void; onCancel: (from: Element) => void }) {
  const [words, setWords] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const own = words.trim();
  return (
    <div className="lhs-pick">
      <input
        ref={field}
        className="lhs-pick__field"
        type="text"
        aria-label="The place's name"
        placeholder={stop.around.length > 0 ? "Pick one below, or type its name" : "Type its name"}
        maxLength={STOP_NAME_MAX}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && own !== "") onName(own, event.currentTarget);
          if (event.key !== "Escape") return;
          event.preventDefault();
          onCancel(event.currentTarget);
        }}
      />
      {stop.around.length > 0 && (
        <ul className="lhs-pick__list">
          {stop.around.map((place) => (
            <li key={place.name}>
              <Button part="lhs-pick-place" onPress={(event) => onName(place.name, event.currentTarget)}>
                <span className="lhs-pick__name">{place.name}</span>
                <span className="lhs-pick__line">{[place.what, `${place.meters} m`].filter((part) => part !== null).join(" · ")}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="lhs__actions">
        {own !== "" && (
          <Button part="lhs-own" onPress={(event) => onName(own, event.currentTarget)}>
            Name it “{own}”
          </Button>
        )}
        <Button part="lhs-nowhere" onPress={(event) => onName(null, event.currentTarget)}>
          No place
        </Button>
        <Button part="lhs-cancel" onPress={(event) => onCancel(event.currentTarget)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** One stop: when it was, its name and what named it, and at the press of a button its picker. */
function Stop({ stop, onSay }: { stop: StopFacts; onSay: (step: string, body: object) => Promise<string | null> }) {
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const refocus = useRefocus();
  const nameButton = useRef<HTMLButtonElement>(null);
  const handOn = (from: Element) => refocus.after(() => nameButton.current, from);
  const say = (step: string, body: object, from: Element) => {
    handOn(from);
    void onSay(step, { from: stop.from, ...body }).then((failed) => {
      setProblem(failed);
      if (failed === null) setPicking(false);
    });
  };
  const said = saidText(stop);
  return (
    <li className="lhs-stop">
      <div className="lhs-stop__when">{whenText(stop)}</div>
      {stop.named !== null && <div className="lhs-stop__name">{stop.named}</div>}
      {said !== null && <div className="lhs-stop__said">{said}</div>}
      {picking ? (
        <Picker
          stop={stop}
          onName={(name, from) => say("", { name }, from)}
          onCancel={(from) => {
            handOn(from);
            setPicking(false);
          }}
        />
      ) : (
        <div className="lhs__actions">
          <Button part="lhs-name" ref={nameButton} onPress={() => setPicking(true)}>
            {stop.named === null && stop.by === null ? "Name it" : "Change"}
          </Button>
          {stop.by === "him" && (
            <Button part="lhs-clear" onPress={(event) => say("/clear", {}, event.currentTarget)}>
              Clear
            </Button>
          )}
        </div>
      )}
      {problem !== null && <div className="lhs__problem">Not saved: {problem}</div>}
    </li>
  );
}

/** The stops of the walk `walk`; nothing for one with none. */
function Stops({ walk, reread }: { walk: string; reread: (() => void) | undefined }) {
  const [stops, setStops] = useState<readonly StopFacts[]>([]);
  useEffect(() => {
    const abort = new AbortController();
    getUrl<StopsAnswer>(stopsUrl(walk), abort.signal).then(
      (answer) => setStops(answer.stops),
      // The module off, or the archive away: nothing is drawn.
      () => {},
    );
    return () => abort.abort();
  }, [walk]);
  if (stops.length === 0) return null;
  const onSay = (step: string, body: object) =>
    post(step, { walk, ...body }).then(
      (answer) => {
        setStops(answer.stops);
        reread?.();
        return null;
      },
      (error: Error) => error.message,
    );
  return (
    <section className="lhs" aria-label="Where you stopped">
      <h3 className="lhs__title c-label">Where you stopped</h3>
      <ul className="lhs__list">
        {stops.map((stop) => (
          <Stop key={stop.from} stop={stop} onSay={onSay} />
        ))}
      </ul>
    </section>
  );
}

/** The stops of the walk whose row of the calendar is open, to name at a desk; nothing under any other row. */
export function WalkStops({ entry, reread }: AlongsideEntryAt) {
  const narrow = useNarrow();
  if (narrow || IN_DEMO || entry.module !== EXERCISE || entry.origin !== LOCATION_HISTORY || !entry.nativeId.startsWith("walk-from-")) return null;
  return <Stops key={entry.nativeId} walk={entry.nativeId} reread={reread} />;
}
