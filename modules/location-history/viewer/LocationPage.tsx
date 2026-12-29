// The Location page (/life-archive/location): the owner's days as Google Maps' Timeline inferred them, one archive
// day at a time (06:00 to 06:00 in the archive's time zone), stepped through with the arrows beside its date or picked
// from the path coverage's strip; the day is in the address (?day=YYYY-MM-DD), so a reload keeps it. The reviewed map
// (the captain's nine rounds on the board) is its pattern: on a wide screen an 8+4 grid, the map and the path coverage
// on the left, the day's visits and trips and the selected one's details on the right; on a phone one column, map,
// list, coverage, details. Selecting a visit or a trip frames it on the map alone (a trip's Start and End labelled, its
// own path points only) and keeps the list where it was; Day view brings the day back. Every number is Google's
// estimate, and the page says so. The iPhone recorder's points and visits (docs/recorder-contract.md), and the trips
// between its visits (their modes inferred, saying from what), are a layer of their own beside Google's, in their own
// colour, list and counts: the map draws both or either alone, a day the
// recorder alone holds is a day like any other, and Google's gaps stay Google's. The recorder's rough fixes (less
// precise than wire.ts's ROUGH_FIX_M) are hidden from the map until the legend's switch shows them, as faded circles.

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button, Card, Figures, getUrl, Icon, longDateText, Segmented, Stop, Stops, Strip, TIME_ZONE, timeText, useNarrow } from "life-archive/sdk/viewer.ts";
import { dayUrl, ROUGH_FIX_M, TIMELINE_API, tripModeLabel, type DayAnswer, type Gap, type PathPoint, type RecorderTrip, type RecorderVisit, type TimelineAnswer, type TimelineDay, type TimelineEntry } from "../wire.ts";
import { Coverage } from "./Coverage.tsx";
import { DayMap } from "./DayMap.tsx";
import { Details } from "./Details.tsx";
import { countOf, entryId, layerOf, metresText, placesOf, placeText, pointsText, recorderEntries, regionHolding, roughText, selectedEntry, shownRecorder, startText, untilText, type Layers, type Selection } from "./model.ts";
import "./location.tokens.css";
import "./location.css";

/** The place the archive's zone is named for ("Melbourne" for Australia/Melbourne), as the page says its days' zone. */
const zonePlace = (): string => TIME_ZONE.split("/").at(-1)!.replaceAll("_", " ");

const dayInAddress = (): string | null => new URLSearchParams(location.search).get("day");

/**
 * The day the page opens on with none in the address: the latest with both a trip and path points of Google's or
 * anything of the recorder's, else the latest.
 */
export function openingDay(answer: TimelineAnswer): string | null {
  const days = answer.days;
  return days.findLast((day) => (day.trips > 0 && day.points > 0) || day.recorder.points + day.recorder.visits > 0)?.day ?? days.at(-1)?.day ?? null;
}

/** The map's layers, as the switch under it offers them. */
const LAYERS = [
  { key: "both", label: "Both" },
  { key: "google", label: "Google" },
  { key: "recorder", label: "Recorder" },
] as const;

/** What the map card's title says of the day: Google's counts and the recorder's, each only where it holds something. */
function dayCountText(shown: TimelineDay | undefined): string {
  if (!shown) return "This day";
  const google = shown.snapshot !== null ? `Google: ${countOf(shown.visits, "visit")} · ${countOf(shown.trips, "trip")} · ${countOf(shown.points, "path point")}` : null;
  const recorder = shown.recorder.points + shown.recorder.visits > 0 ? `Recorder: ${countOf(shown.recorder.visits, "visit")} · ${countOf(shown.recorder.points, "point")}` : null;
  return ["This day", google, recorder].filter(Boolean).join(" · ") + (google || recorder ? "" : " · nothing recorded");
}

export function LocationPage() {
  const [answer, setAnswer] = useState<TimelineAnswer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [day, setDay] = useState<DayAnswer | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [frame, setFrame] = useState(0);
  const [layers, setLayers] = useState<Layers>("both");
  const [rough, setRough] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const mapCard = useRef<HTMLDivElement>(null);
  const detailCard = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();

  useEffect(() => {
    const abort = new AbortController();
    getUrl<TimelineAnswer>(TIMELINE_API, abort.signal)
      .then((got) => {
        setAnswer(got);
        const asked = dayInAddress();
        setCurrent(asked && got.days.some((d) => d.day === asked) ? asked : openingDay(got));
      })
      .catch((error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, []);

  // The day, read when it changes; the selection kept only when it came with the change (a gap picked).
  const pending = useRef<Selection>(null);
  useEffect(() => {
    if (!current) return;
    const abort = new AbortController();
    if (dayInAddress() !== current) history.replaceState(history.state, "", `${location.pathname}?day=${current}`);
    getUrl<DayAnswer>(dayUrl(current), abort.signal)
      .then((got) => {
        setDay(got);
        setSelection(pending.current);
        pending.current = null;
        setFrame((n) => n + 1);
        if (list.current) list.current.scrollTop = 0;
      })
      .catch((error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, [current]);

  const index = answer && current ? answer.days.findIndex((d) => d.day === current) : -1;
  const region = useMemo(() => (answer && day ? regionHolding(answer.maps, placesOf(day)) : null), [answer, day]);

  if (failed) return <p className="loc-empty">The location history is unavailable: {failed}</p>;
  if (!answer) return <p className="loc-empty">Loading…</p>;
  if (answer.days.length === 0) {
    return (
      <Card title="Location">
        <p className="loc-muted">
          No Timeline is kept yet, and the iPhone recorder has sent nothing. Export the Timeline in the iPhone's Google Maps (Settings, Location & Privacy, Export
          Timeline data), file it in platform-exports/google-timeline/&lt;export date&gt;/, then import it: npm run archive -- import google-timeline-export &lt;its
          folder&gt;. For the recorder, issue the phone a token: npm run archive -- recorder issue iphone.
        </p>
      </Card>
    );
  }

  /** A choice from a layer the map hides brings both back, so what is chosen is drawn: every selection passes here. */
  const drawLayerOf = (next: Selection) => {
    const layer = layerOf(next);
    if (layer && layers !== "both" && layer !== layers) setLayers("both");
  };
  /** Steps to day `to`, with `with_` selected on it (a gap picked), now or once it is read. */
  const go = (to: number, with_: Selection = null) => {
    drawLayerOf(with_);
    const next = answer.days[Math.max(0, Math.min(answer.days.length - 1, to))];
    if (next.day === current) {
      setSelection(with_);
      setFrame((n) => n + 1);
      return;
    }
    pending.current = with_;
    setCurrent(next.day);
  };
  const choose = (next: Selection, reframe: boolean) => {
    setSelection(next);
    drawLayerOf(next);
    if (reframe) setFrame((n) => n + 1);
  };
  const chooseLayers = (next: Layers) => {
    setLayers(next);
    const layer = layerOf(selection);
    if (layer && next !== "both" && layer !== next) setSelection(null);
    setFrame((n) => n + 1);
  };
  const chooseRough = (next: boolean) => {
    setRough(next);
    setFrame((n) => n + 1);
  };
  const reveal = (card: RefObject<HTMLDivElement | null>) => card.current?.scrollIntoView({ block: "start" });
  /** A path point picked on the map: its details, in the trip it was picked in; on a phone the details brought into view. */
  const pointPicked = (point: PathPoint) => {
    const trip = selectedEntry(selection);
    choose({ kind: "point", point, trip: trip?.kind === "trip" ? trip : null }, false);
    if (narrow) reveal(detailCard);
  };
  const pickGap = (gap: Gap) => {
    const middle = (gap.from + gap.to) / 2;
    const at = answer.days.findIndex((d) => d.start <= middle && middle < d.end);
    if (at >= 0) go(at, { kind: "gap", gap });
  };

  const entry = selectedEntry(selection);
  const shown = answer.days[index];
  const count = !day
    ? "Loading…"
    : entry
      ? entry.kind === "visit"
        ? `Selected visit · ${entry.label}`
        : `Selected trip · ${entry.label} · ${pointsText(entry.path.length).toLowerCase()}`
      : selection?.kind === "recorder-visit"
        ? `Selected recorder visit · ${placeText(selection.visit.place, day.named)}`
        : selection?.kind === "recorder-trip"
          ? `Selected recorder trip · ${tripModeLabel(selection.trip.mode)}`
          : selection?.kind === "recorder-point"
            ? `Selected recorder point · ${timeText(selection.point.at)}`
            : dayCountText(shown);

  return (
    <div className="loc">
      <header className="loc__top">
        <div>
          <h2>{current ? longDateText(current) : ""}</h2>
          <p>Google Maps Timeline and the iPhone recorder · the archive's day, 06:00 to 06:00 {zonePlace()} time</p>
        </div>
        <nav className="loc__steps" aria-label="Timeline day">
          <Button className="loc__step" label="Previous day" disabled={index <= 0} focusableWhenDisabled onPress={() => go(index - 1)}>
            <Icon name="prev" />
          </Button>
          <Button className="loc__step" label="Next day" disabled={index >= answer.days.length - 1} focusableWhenDisabled onPress={() => go(index + 1)}>
            <Icon name="next" />
          </Button>
        </nav>
      </header>

      <div className="loc__grid">
        <div ref={mapCard} className="loc__map">
          <Card
            flush
            className="loc__map-card"
            title={<span aria-live="polite">{count}</span>}
            aside={
              <span className="loc-bar__actions">
                <Segmented label="Layers on the map" touch="rare" segments={LAYERS} chosen={layers} onChoose={(key) => chooseLayers(key as Layers)} />
                {selection && narrow && (
                  <Button className="loc-small" onPress={() => reveal(detailCard)}>
                    Details
                  </Button>
                )}
                {selection && (
                  <Button className="loc-small" onPress={() => choose(null, true)}>
                    Day view
                  </Button>
                )}
              </span>
            }
          >
            {day && (
              <DayMap
                day={day}
                region={region}
                selection={selection}
                layers={layers}
                rough={rough}
                frame={frame}
                onEntry={(e) => choose({ kind: "entry", entry: e }, true)}
                onPoint={pointPicked}
                onRecorder={(picked) => {
                  choose(picked, false);
                  if (narrow) reveal(detailCard);
                }}
              />
            )}
            <MapFooter answer={answer} day={day} regionShown={region !== null} selection={selection} layers={layers} rough={rough} onRough={chooseRough} />
          </Card>
        </div>

        <Card
          className="loc__list"
          title="Visits and trips"
          aside={
            (entry || layerOf(selection) === "recorder") && narrow ? (
              <span className="loc-bar__actions">
                <Button className="loc-small" onPress={() => reveal(mapCard)}>
                  Map
                </Button>
                <Button className="loc-small" onPress={() => reveal(detailCard)}>
                  Details
                </Button>
              </span>
            ) : (
              <span className="loc-head__note">Google's and the recorder's</span>
            )
          }
        >
          <div ref={list} className="loc-lists">
            <h4 className="loc-lists__head">
              <span className="loc-symbol loc-symbol--visit" aria-hidden="true" />
              <span>
                Google Timeline <span className="loc-head__note">· Google's estimates</span>
              </span>
            </h4>
            {day && day.entries.length > 0 ? (
              <Stops as="ol" className="loc-entries" aria-label="The day's visits and trips" current={entry?.id}>
                {day.entries.map((e) => (
                  <li key={e.id}>
                    <EntryRow entry={e} day={day} pressed={entry?.id === e.id} onPress={() => choose({ kind: "entry", entry: e }, true)} />
                  </li>
                ))}
              </Stops>
            ) : (
              <p className="loc-empty">{day ? "No visits or trips Google inferred on this day." : "Loading…"}</p>
            )}
            <h4 className="loc-lists__head">
              <span className="loc-symbol loc-symbol--recorder-visit" aria-hidden="true" />
              <span>
                iPhone recorder{" "}
                <span className="loc-head__note">
                  · {countOf(day?.recorder.points.length ?? 0, "point")}
                  {day && day.recorder.trips.length > 0 && ` · ${countOf(day.recorder.trips.length, "trip")} between its visits`}
                  {day && day.recorder.rough.length > 0 && ` · ${roughText(day.recorder.rough.length)}, left out`}
                </span>
              </span>
            </h4>
            {day && day.recorder.visits.length + day.recorder.trips.length > 0 ? (
              <Stops
                as="ol"
                className="loc-entries"
                aria-label="The recorder's visits and trips"
                current={selection?.kind === "recorder-visit" ? selection.visit.id : selection?.kind === "recorder-trip" ? selection.trip.id : undefined}
              >
                {recorderEntries(day).map((one) => (
                  <li key={entryId(one)}>
                    {one.kind === "visit" ? (
                      <RecorderRow
                        visit={one.visit}
                        day={day}
                        pressed={selection?.kind === "recorder-visit" && selection.visit.id === one.visit.id}
                        onPress={() => choose({ kind: "recorder-visit", visit: one.visit }, true)}
                      />
                    ) : (
                      <RecorderTripRow
                        trip={one.trip}
                        day={day}
                        pressed={selection?.kind === "recorder-trip" && selection.trip.id === one.trip.id}
                        onPress={() => choose({ kind: "recorder-trip", trip: one.trip }, true)}
                      />
                    )}
                  </li>
                ))}
              </Stops>
            ) : (
              <p className="loc-empty">{day ? recorderEmptyText(day, rough) : "Loading…"}</p>
            )}
          </div>
        </Card>

        <Coverage answer={answer} current={current} selection={selection} onDay={(at) => go(at)} onGap={pickGap} />

        <div ref={detailCard} className="loc__detail">
          <Details day={day} selection={selection} onBack={(trip) => choose({ kind: "entry", entry: trip }, false)} />
        </div>
      </div>
    </div>
  );
}

/** What the recorder's list says when it sent no visit on `day`: where its points and rough fixes are, if any, the rough ones shown or not. */
function recorderEmptyText(day: DayAnswer, roughShown: boolean): string {
  const { points, rough } = day.recorder;
  if (points.length === 0 && rough.length === 0) return "The recorder sent nothing on this day.";
  const one = rough.length === 1;
  const roughWhere = `its ${roughText(rough.length)} (less precise than ${metresText(ROUGH_FIX_M)}) ${roughShown ? (one ? "is the faded circle" : "are the faded circles") : `${one ? "is" : "are"} hidden from the map`}`;
  const where = [points.length > 0 && "its points are on the map", rough.length > 0 && roughWhere].filter(Boolean).join("; ");
  return `No visit the recorder sent on this day; ${where}.`;
}

/** One of the day's visits and trips in the list: its mark, its name, its kind with its path points, and when it starts. */
function EntryRow({ entry, day, pressed, onPress }: { entry: TimelineEntry; day: DayAnswer; pressed: boolean; onPress: () => void }) {
  const points = entry.kind === "trip" ? entry.path.length : entry.points;
  const what = entry.kind === "visit" ? "Visit" : entry.modeUncertain ? "Travel · mode uncertain" : "Travel";
  return (
    <Stop stop={entry.id} className="loc-entry" aria-pressed={pressed} onClick={onPress}>
      <span className={`loc-symbol loc-symbol--${entry.kind}`} aria-hidden="true" />
      <span>
        <strong>{entry.label}</strong>
        <span className="loc-entry__sub">
          {what} · {pointsText(points)}
        </span>
      </span>
      <time className="loc-entry__time" dateTime={new Date(entry.start).toISOString()}>
        <Figures>{startText(entry, day)}</Figures>
      </time>
    </Stop>
  );
}

/** A visit the recorder sent, in its list: its place, when it arrived and departed (or that it is not known yet), and how near. */
function RecorderRow({ visit, day, pressed, onPress }: { visit: RecorderVisit; day: DayAnswer; pressed: boolean; onPress: () => void }) {
  const { from } = visit;
  const departed = visit.departedAt === null ? "departure not yet known" : `until ${untilText(visit.departedAt, day)}`;
  return (
    <Stop stop={visit.id} className="loc-entry loc-entry--recorder" aria-pressed={pressed} onClick={onPress}>
      <span className="loc-symbol loc-symbol--recorder-visit" aria-hidden="true" />
      <span>
        <strong>{placeText(visit.place, day.named)}</strong>
        <span className="loc-entry__sub">
          Recorder visit · {departed} · within {metresText(visit.accuracyM)}
        </span>
      </span>
      <time className="loc-entry__time" dateTime={new Date(from).toISOString()}>
        <Figures>{from < day.start ? "Earlier" : timeText(from)}</Figures>
      </time>
    </Stop>
  );
}

/** A trip between the recorder's visits, in its list: its mode (from the phone's motion, inferred, or not known, and said which), how far, and when it starts. */
function RecorderTripRow({ trip, day, pressed, onPress }: { trip: RecorderTrip; day: DayAnswer; pressed: boolean; onPress: () => void }) {
  const what = `Recorder trip · ${trip.modeFrom.by === "none" ? "mode not known" : trip.modeFrom.by === "activity" ? "mode from the phone's motion" : "mode inferred"}`;
  const reached = trip.to === null ? "not arrived yet" : `${metresText(trip.meters)} along its fixes`;
  return (
    <Stop stop={trip.id} className="loc-entry loc-entry--recorder" aria-pressed={pressed} onClick={onPress}>
      <span className="loc-symbol loc-symbol--recorder-trip" aria-hidden="true" />
      <span>
        <strong>{tripModeLabel(trip.mode)}</strong>
        <span className="loc-entry__sub">
          {what} · {reached}
        </span>
      </span>
      <time className="loc-entry__time" dateTime={new Date(trip.start).toISOString()}>
        <Figures>{trip.start < day.start ? "Earlier" : timeText(trip.start)}</Figures>
      </time>
    </Stop>
  );
}

/** The rough fixes' key in the legend, whole: what the key spells out while their circles are drawn. */
const ROUGH_KEY = `Rough fix, less precise than ${metresText(ROUGH_FIX_M)}: somewhere in its circle`;

/**
 * Under the map: why there is no map under the day, when there is none, and the legend of both layers, which the map
 * draws: one line, each source's name before its own keys, in the seam's strip, which scrolls it sideways where the
 * card is narrower than it (a phone's), so no name is ever left at a line's end without its keys. Its last key is the
 * switch that shows the recorder's rough fixes; it says what a rough fix's circle means while the circles are drawn.
 * The switch of which layers the map draws is in the card's head.
 */
function MapFooter({ answer, day, regionShown, selection, layers, rough, onRough }: { answer: TimelineAnswer; day: DayAnswer | null; regionShown: boolean; selection: Selection; layers: Layers; rough: boolean; onRough: (next: boolean) => void }) {
  const why =
    !day || regionShown || placesOf(day).length === 0
      ? null
      : answer.maps === null
        ? "The maps are kept by the Fitness module, which is off: the day is drawn on a plain ground."
        : "No map kept on this Mac holds this day: download its area's (npm run module -- exercise map download <region>) to see streets under it.";
  // Switched on, yet what is selected or the layers chosen may draw none of the day's.
  const roughDrawn = !day || day.recorder.rough.length === 0 || shownRecorder(day, selection, layers, rough).rough.length > 0;
  return (
    <>
      {why && <p className="loc-note">{why}</p>}
      <div className="loc-legend" aria-label="Map legend">
        <Strip part="loc-legend-strip">
          <div className="loc-legend__line">
            <span className="loc-legend__source">
              <span className="loc-legend__group">Google</span>
              <span className="loc-legend__keys">
                <span className="loc-key">
                  <span className="loc-symbol loc-symbol--visit" />
                  Visit
                </span>
                <span className="loc-key">
                  <span className="loc-symbol loc-symbol--trip" />
                  Trip end
                </span>
                <span className="loc-key">
                  <span className="loc-symbol loc-symbol--point" />
                  Path point
                </span>
                <span className="loc-key">
                  <span className="loc-symbol loc-symbol--gap" />
                  No path point near
                </span>
              </span>
            </span>
            <span className="loc-legend__source">
              <span className="loc-legend__group">Recorder</span>
              <span className="loc-legend__keys">
                <span className="loc-key">
                  <span className="loc-symbol loc-symbol--recorder-visit" />
                  Visit
                </span>
                <span className="loc-key">
                  <span className="loc-symbol loc-symbol--recorder-point" />
                  Point
                </span>
                {/* Named by the words it shows, state included, as a voice user says it (WCAG's label in name): the
                    key spelt out while its circles are drawn and its first words while they are not, when its
                    tooltip, the description, says what a rough fix is. */}
                <Button
                  className="loc-key loc-rough-switch"
                  touch="rare"
                  pressed={rough}
                  title={rough ? "Hide the rough fixes from the map" : `Show the rough fixes on the map, each as a faded circle: a fix less precise than ${metresText(ROUGH_FIX_M)}, somewhere in its circle`}
                  onPress={() => onRough(!rough)}
                >
                  <span className="loc-symbol loc-symbol--recorder-rough" aria-hidden="true" />
                  <span>
                    {rough ? ROUGH_KEY : "Rough fix"} · {!rough ? "hidden" : roughDrawn ? "shown" : "none drawn here"}
                  </span>
                </Button>
              </span>
            </span>
          </div>
        </Strip>
      </div>
    </>
  );
}
