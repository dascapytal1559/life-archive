// The Location page's Details: with nothing selected, the day's path points along the day; a visit's or a trip's times,
// place or ends, Google's mode, distance and confidences and the path points in its interval; a path point's time and
// place (no accuracy: the export has none); a gap's two sides; and the iPhone recorder's, apart: with nothing selected
// its points along the day, a visit's arrival and departure (said not yet known while the phone does not know it), place
// and accuracy, a trip's start and end (said still open while no visit ends it), ends, length along its fixes and the
// mode with where it came from (the phone's motion activity, else inferred, never as if recorded) and the workout over
// it, and a point's time, place and accuracy. Home and work, a trip's end or a point near one among them, are
// named by those words, never by their coordinates. Every figure from Google is said to be its estimate, and an
// uncertain mode or a trip too long to be one is said so.

import { Button, Card, countText, dateText, timeText } from "life-archive/sdk/viewer.ts";
import { JOIN_MS, namedNear, tripModeLabel, type DayAnswer, type PathPoint, type RecorderTrip, type RecorderVisit, type TripEntry } from "../wire.ts";
import { coordinatesText, metresText, modeFromText, phoneText, workoutText, onDay, percentText, placeText, pointsText, recorderPath, recorderPointsIn, spanText, type Selection } from "./model.ts";

const fullTime = (ms: number): string => `${dateText(ms)} · ${timeText(ms)}`;

export function Details({ day, selection, onBack }: { day: DayAnswer | null; selection: Selection; onBack: (trip: TripEntry) => void }) {
  return (
    <Card title="Details">
      <div className="loc-body" aria-live="polite">
        {day ? <DetailsOf day={day} selection={selection} onBack={onBack} /> : <p className="loc-muted">Loading…</p>}
      </div>
    </Card>
  );
}

function DetailsOf({ day, selection, onBack }: { day: DayAnswer; selection: Selection; onBack: (trip: TripEntry) => void }) {
  if (!selection) {
    return (
      <>
        <h4>Google's path points on this day</h4>
        <PathStrip from={day.start} to={day.end} points={day.points} />
        <h4>Recorder points on this day</h4>
        <PathStrip from={day.start} to={day.end} points={recorderPath(day.recorder.points)} recorder />
      </>
    );
  }
  if (selection.kind === "recorder-visit") return <RecorderVisitDetails day={day} visit={selection.visit} />;
  if (selection.kind === "recorder-trip") return <RecorderTripDetails day={day} trip={selection.trip} />;
  if (selection.kind === "recorder-point") {
    const { at, place, accuracyM } = selection.point;
    return (
      <>
        <h4>Recorder point</h4>
        <Facts facts={[["Time", fullTime(at)], namedNear(place, day.named) ? ["Place", namedNear(place, day.named)!] : ["Coordinates", coordinatesText(place)], ["Accuracy", `Within ${metresText(accuracyM)}`]]} />
        <p className="loc-muted">Recorded by the iPhone recorder when the phone moved a fair way (iOS's significant-change monitoring).</p>
      </>
    );
  }
  if (selection.kind === "point") {
    const [at, lat, lng] = selection.point;
    const trip = selection.trip;
    const named = namedNear([lat, lng], day.named);
    return (
      <>
        <div className="loc-detail-head">
          <h4>Path point</h4>
          {trip && (
            <Button className="loc-small" onPress={() => onBack(trip)}>
              Back to trip
            </Button>
          )}
        </div>
        <Facts facts={[["Time", fullTime(at)], named ? ["Place", named] : ["Coordinates", coordinatesText([lat, lng])], ["Accuracy", "Not in the export"]]} />
      </>
    );
  }
  if (selection.kind === "gap") {
    const { from, to } = selection.gap;
    return (
      <>
        <h4>Gap between path points</h4>
        <Facts facts={[["Last point", fullTime(from)], ["Next point", fullTime(to)], ["Length", spanText(to - from)]]} />
        <p className="loc-muted">Google may still have inferred a visit or a trip in this time; the path points alone say nothing of it.</p>
      </>
    );
  }
  const entry = selection.entry;
  const facts: Array<[string, string]> = [["Start", fullTime(entry.start)], ["End", fullTime(entry.end)], ["Length", spanText(entry.end - entry.start)]];
  let points: readonly PathPoint[];
  if (entry.kind === "visit") {
    facts.push(["Place", entry.labelled ? entry.label : [entry.address, coordinatesText(entry.place)].filter(Boolean).join(" · ")]);
    if (entry.semantic && !entry.labelled) facts.push(["Google's type", entry.semantic]);
    if (entry.level !== null) facts.push(["Visit level", String(entry.level)]);
    if (entry.placeId && !entry.labelled) facts.push(["Google place id", entry.placeId]);
    facts.push(["Google's confidence", percentText(entry.probability)], ["In the place", percentText(entry.placeProbability)], ["Path points in it", String(entry.points)]);
    points = day.points.filter(([at]) => at >= entry.start && at < entry.end);
  } else {
    facts.push(["Google's mode", entry.mode ?? "None given"], ["Mode confidence", percentText(entry.modeProbability)]);
    if (entry.meters !== null) facts.push(["Google's distance", metresText(entry.meters)]);
    facts.push(["Start place", placeText(entry.from, day.named)], ["End place", placeText(entry.to, day.named)], ["Google's confidence", percentText(entry.probability)], ["Path points in it", String(entry.path.length)]);
    points = entry.path;
  }
  return (
    <>
      <h4>{entry.label}</h4>
      <Facts facts={facts} />
      {entry.kind === "trip" && entry.modeUncertain && (
        <p className="loc-caution">{entry.mode ? `Google is unsure of this mode (${percentText(entry.modeProbability)}): check it against your memory.` : "Google gave no mode for this trip."}</p>
      )}
      {entry.kind === "trip" && entry.long && <p className="loc-caution">Longer than one trip plausibly is ({spanText(entry.end - entry.start)}): Google may have joined several, or missed a stop.</p>}
      {entry.kind === "trip" && (
        <p className="loc-muted">
          {entry.path.length === 0
            ? "Google inferred both ends; it kept no path point for this trip, so no line is drawn."
            : "The path points fall within the trip's time; Google estimated its ends and its mode."}
        </p>
      )}
      <PathStrip from={entry.start} to={entry.end} points={points} />
    </>
  );
}

/** A visit the recorder sent: its arrival and departure as the phone knew them, its place and accuracy, and its points. */
function RecorderVisitDetails({ day, visit }: { day: DayAnswer; visit: RecorderVisit }) {
  const facts: Array<[string, string]> = [
    ["Arrived", visit.arrivedAt === null ? "Not known" : fullTime(visit.arrivedAt)],
    ["Departed", visit.departedAt === null ? "Not yet known" : fullTime(visit.departedAt)],
  ];
  if (visit.arrivedAt !== null && visit.departedAt !== null) facts.push(["Length", spanText(visit.departedAt - visit.arrivedAt)]);
  facts.push(["Place", placeText(visit.place, day.named)], ["Accuracy", `Within ${metresText(visit.accuracyM)}`]);
  const { from, to } = onDay(day, visit);
  return (
    <>
      <h4>Recorder visit</h4>
      <Facts facts={facts} />
      <p className="loc-muted">
        {visit.ends === "departure"
          ? "Recorded by the iPhone recorder (iOS's visit monitoring), apart from Google's estimates."
          : `The phone had not left when it last sent this visit; its departure comes with a later event. ${
              visit.ends === "next-event"
                ? `It is taken to last to ${fullTime(visit.to)}, when the phone next recorded something away from it.`
                : `Nothing was recorded after it when this day was read, so it is taken to last to ${fullTime(visit.to)}.`
            }`}
      </p>
      {to > from && <PathStrip from={from} to={to} points={recorderPath(recorderPointsIn(day, visit))} during="in it on this day" recorder />}
      {(from > visit.from || to < visit.to) && <p className="loc-muted">It runs beyond this day: its strip and its points on the map are this day's alone.</p>}
    </>
  );
}

/** A trip between two of the recorder's visits: its start and end and how each is known, its ends, its length along its fixes, its mode and what that was inferred from, what the phone called it, and its points. */
function RecorderTripDetails({ day, trip }: { day: DayAnswer; trip: RecorderTrip }) {
  const open = trip.to === null;
  const facts: Array<[string, string]> = [
    [trip.begins === "departure" ? "Left" : "Left by", fullTime(trip.start)],
    [open ? "Arrived" : trip.ends === "arrival" ? "Arrived" : "Arrived by", open ? "Not yet: no visit after it" : fullTime(trip.end)],
  ];
  if (!open) facts.push(["Length", spanText(trip.end - trip.start)]);
  facts.push(["From", placeText(trip.from, day.named)], ["To", trip.to ? placeText(trip.to, day.named) : "Not known yet"], ["Along its fixes", metresText(trip.meters)], ["Mode", tripModeLabel(trip.mode)], ["How the mode is known", modeFromText(trip)], ["What the phone called it", phoneText(trip)], ["Workout over it", trip.workout ? workoutText(trip.workout) : "None"], ["Recorder points in it", String(trip.points)]);
  const { from, to } = onDay(day, trip);
  return (
    <>
      <h4>Recorder trip</h4>
      <Facts facts={facts} />
      <p className="loc-muted">
        The recorder keeps visits and points, never trips: this is the way between {open ? "a visit and wherever the phone is now" : "two of its visits"}, worked out from them, its
        length the straight lines between its fixes (so the way taken was at least this long).
        {trip.begins === "next-event" && " The phone sent no departure for the visit it left, so it began at the phone's next event away from that place."}
        {trip.ends === "visit-first-seen" && " The phone sent no arrival for the visit it reached, so it ended by when the phone first saw that visit."}
      </p>
      {to > from && <PathStrip from={from} to={to} points={recorderPath(recorderPointsIn(day, trip))} during="in it on this day" recorder />}
      {(from > trip.start || to < trip.end) && <p className="loc-muted">It runs beyond this day: its strip and its points on the map are this day's alone.</p>}
    </>
  );
}

function Facts({ facts }: { facts: ReadonlyArray<[string, string]> }) {
  return (
    <dl className="loc-facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The path points along a stretch: a tick each, green between two no further apart than ten minutes, grey elsewhere;
 * the recorder's in its own colour. `during` says which stretch it counts.
 */
export function PathStrip({ from, to, points, during = "in this time", recorder = false }: { from: number; to: number; points: readonly PathPoint[]; during?: string; recorder?: boolean }) {
  const what = recorder ? (points.length === 0 ? "No recorder points" : `${countText(points.length)} recorder point${points.length === 1 ? "" : "s"}`) : pointsText(points.length);
  const span = Math.max(1, to - from);
  const at = (ms: number) => `${Math.min(99.8, Math.max(0, ((ms - from) / span) * 100))}%`;
  return (
    <>
      <div className={recorder ? "loc-strip loc-strip--recorder" : "loc-strip"} role="img" aria-label={`${what} ${during}; ${recorder ? "coloured" : "green"} between points up to ten minutes apart`}>
        {points.map(([ms], n) => {
          const before = points[n - 1]?.[0];
          const joined = before !== undefined && ms > before && ms - before <= JOIN_MS;
          return (
            <span key={`${ms}-${n}`}>
              {joined && <span className="loc-strip__span" style={{ left: at(before), width: `${((ms - before) / span) * 100}%` }} />}
              <span className="loc-strip__tick" style={{ left: at(ms) }} />
            </span>
          );
        })}
      </div>
      <p className="loc-muted">{what} {during} · grey where no {recorder ? "recorder point" : "path point"} is near</p>
    </>
  );
}
