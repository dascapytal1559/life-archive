// Fitness in the console, the module's page (../viewer.tsx declares it; Exercise until the captain renamed it): every
// workout the archive has, laid out as the training logs people know do it (a feed of activities newest first, a weekly
// summary beside it, and a page for each activity), in the console's own look.
// Its view, Activities, is the aspect's address; an activity's page is the same view with ?activity=<id> in the
// address, so a reload, a link or the back button opens it again. Its second tab is Bryan Johnson (Pillars.tsx).
//
//   The feed: a card an activity, its sport, when, its name, distance, moving time, pace (speed on a bike) and
//     average heart rate, its time in zones as one line of colours, and its route's thumbnail where it has one; each
//     opens its page.
//   The zone 2 target (Zone2.tsx), first, over the feed: this week's minutes in zone 2 against the archive's weekly
//     target (data/exercise.json), and the recent weeks' against it.
//   The page's right third, one column of the same grid: the week's gym sessions (Gym.tsx) beside the zone 2 target,
//     and beside the feed the summaries: this week's distance, moving time and activities and all activities as KPIs
//     two by two, and under them every sport by its own measure (cycling and walking by time, running by distance,
//     each gym type by its load). On a phone the feed comes straight after the zone 2 target, and the gym card and
//     the summaries fold into one line between them, which says the week's gym sessions and distance.
//   A workout logged in Rituals is a copy of the activity it is, or a card of its own, known by its day alone, its log
//     (gym sets a line an exercise) on its card and page.
//   An activity's page: its numbers, its route large, its splits a kilometre at a time, its heart rate over time and
//     its time in each heart-rate zone (by exercise.json's zones, else Polar's, and it says whose), with both a Garmin
//     and a Polar copy its two copies compared (Compare.tsx), where it came from, and its Delete (DeleteActivity.tsx): every
//     copy of it gone for good, after one confirmation, and the page back at the feed.
//
// Heart rate is shown only where the captain trusts it (by his rule for each source; a Garmin copy's whatever its
// sensor, which the page names), Polar's copy over Garmin's; an activity without says why. A route is drawn on the map of its area kept on this Mac (../server/maps/), read from this server
// alone, never from a tile server, which would be told where he went (server/privacy/policy.ts); outside every
// map downloaded, over none, saying so. Everything comes from GET /life-archive/api/m/exercise/activities (../wire.ts).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button, Card, Disclosure, Facts, Figures, Icon, Kpi, Kpis, LOCALE, Stop, Stops, Tip, useNarrow, useStops, type IconDrawing, type IconName, type View } from "life-archive/sdk/viewer.ts";
import {
  ACTIVITIES_API, FITNESS_ASPECT, fitnessPath, RITUALS_SOURCE, type ActivityDeleted, type ActivityDetail, type ActivitySummary, type ExerciseAnswer, type Family, type RitualsLog, type Split,
  type Zone2, type ZoneSettings, zoneSeconds,
} from "../wire.ts";
import { FITNESS_ICON } from "../icons.ts";
import { CompareCard, hasGarminAndPolar } from "./Compare.tsx";
import { DeleteActivity } from "./DeleteActivity.tsx";
import { HeartRateChart, SplitsTable, ZoneBars, ZoneLine } from "./Drawings.tsx";
import { NO_MAP, regionName, RouteMapLarge, RouteThumb } from "./RouteMap.tsx";
import { GymPanel } from "./Gym.tsx";
import { Playback } from "./playback/Playback.tsx";
import { Zone2Panel } from "./Zone2.tsx";
import { clockText, distanceText, durationText, logLines, minutesText, speedLabel, spanText, speedText, sportTotals, sportTotalsNote, sportTotalsText, timeText, weekLabel, weeksTo, zonesByText, type SportTotals, type WeekTotals } from "./format.ts";
import "./exercise.tokens.css";
import "./exercise.css";
import "./activity.css";

/** How many weeks the weekly charts (zone 2, gym) show. */
export const WEEKS_SHOWN = 12;

export function exerciseViews(): View[] {
  return [
    {
      key: "exercise-activities",
      label: "Activities",
      aspects: [FITNESS_ASPECT],
      section: "activities",
      blurb: "Every workout, newest first, with the week's zone 2 against its target and the week's totals; each opens its route, heart rate, splits and Rituals log.",
      component: () => <Exercise />,
    },
  ];
}

/** Each family's icon. */
const SPORT_ICONS: Record<Family, IconName | IconDrawing> = { run: "workout", walk: "walk", ride: "ride", swim: "swim", other: FITNESS_ICON };

const activityOf = (search: string) => new URLSearchParams(search).get("activity");
const playOf = (search: string) => new URLSearchParams(search).get("play") === "1";

/** Whether the focus is on nothing (the page's body): what the page's own moves of the focus never take it from. */
const focusOnNothing = () => document.activeElement === null || document.activeElement === document.body;

/** The feed's Tab stop: the card Tab lands on (the activity last left, else the first). */
const feedStop = () => document.querySelector<HTMLElement>(".ex__feed .ex-card__link[tabindex='0']");

function Exercise() {
  const [answer, setAnswer] = useState<ExerciseAnswer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(() => activityOf(location.search));
  /** The last activity deleted, said above the feed. */
  const [gone, setGone] = useState<string | null>(null);
  /**
   * The activity whose page was last left for the feed (or, after a delete, its neighbour in the feed): its card is the
   * feed's Tab stop, and takes the focus as the feed comes back. Null until a page is left.
   */
  const [left, setLeft] = useState<string | null>(null);
  /** Whether the page has moved between the feed and an activity since it opened: the focus is then the page's to place. */
  const [moved, setMoved] = useState(false);
  const openNow = useRef(open);
  openNow.current = open;
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const back = () => {
      const next = activityOf(location.search);
      if (next === openNow.current) return;
      if (next === null) setLeft(openNow.current);
      setMoved(true);
      setOpen(next);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    fetch(ACTIVITIES_API, { signal: abort.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as ExerciseAnswer & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
        setAnswer(body);
      })
      .catch((error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, []);

  /** Opens an activity's page (or the feed) in place, the surface back at its top; a modified click as the browser would. */
  const go = (activity: string | null) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    history.pushState(null, "", fitnessPath(activity ?? undefined));
    if (activity === null) setLeft(open);
    setMoved(true);
    setOpen(activity);
    setGone(null);
    top.current?.closest(".console__scroll")?.scrollTo(0, 0);
  };

  /** An activity deleted: gone from the feed, and the feed shown in its page's place (its address no longer opens). */
  const deleted = (title: string) => (done: ActivityDeleted) => {
    // Its neighbour in the feed takes the focus in its place: the one after it (older), else the one before.
    const known = answer?.activities ?? [];
    const at = known.findIndex((a) => a.id === done.id);
    setLeft((at >= 0 ? (known[at + 1] ?? known[at - 1])?.id : undefined) ?? null);
    setAnswer((was) => was && { ...was, activities: was.activities.filter((a) => a.id !== done.id) });
    history.replaceState(null, "", fitnessPath());
    setMoved(true);
    setOpen(null);
    setGone(`Deleted ${title}: ${done.copies === 1 ? "its copy" : `its ${done.copies} copies`} and ${done.files === 1 ? "1 file" : `${done.files} files`}, for good.`);
    top.current?.closest(".console__scroll")?.scrollTo(0, 0);
  };

  if (failed) return <p className="ex__message">The activities are unavailable: {failed}</p>;
  if (!answer) return <p className="ex__message">Loading…</p>;
  return (
    <div className="ex" ref={top}>
      {open ? (
        <ActivityPage id={open} summary={answer.activities.find((a) => a.id === open) ?? null} today={answer.today} zones={answer.zones} arrived={moved} back={go(null)} onDeleted={deleted} />
      ) : (
        <>
          {gone && (
            // Focusable from code alone: where the focus goes after a delete that left the feed empty.
            <p className="ex-delete__done" role="status" tabIndex={-1}>
              {gone}
            </p>
          )}
          <Feed answer={answer} open={go} left={left} />
        </>
      )}
    </div>
  );
}

function Feed({ answer, open, left }: { answer: ExerciseAnswer; open: (id: string) => (event: MouseEvent) => void; left: string | null }) {
  const { activities, today } = answer;
  const weeks = useMemo(() => weeksTo(activities, today, WEEKS_SHOWN), [activities, today]);
  const [lastWeek, week] = weeks.slice(-2);
  const total = activities.reduce((n, a) => n + (a.distanceM ?? 0), 0);
  const sports = useMemo(() => sportTotals(activities), [activities]);
  const narrow = useNarrow();
  const cards = useStops();
  const feed = useRef<HTMLElement>(null);

  // Back from an activity's page (All activities, the browser's Back, a delete): its card scrolled into sight in the
  // console's surface, then given the focus, unless the focus has gone somewhere since. On its first drawing alone.
  useLayoutEffect(() => {
    if (left === null || !focusOnNothing()) return;
    const card = [...(feed.current?.querySelectorAll<HTMLElement>("[data-activity]") ?? [])].find((link) => link.dataset.activity === left);
    if (!card) return;
    card.closest(".ex-card")?.scrollIntoView({ block: "center" });
    cards.focus(left, { preventScroll: true });
  }, []);

  // The week's figures and every sport's, beside the feed on a desk; on a phone folded with the gym card over it.
  const summaries = (
    <aside className="ex__side" aria-label="Summaries">
      <Kpis label="This week">
        <Kpi label="This week" value={distanceText(week.distanceM).replace(" km", "")} unit="km" note={`from Monday ${weekLabel(week.from)} · last week ${distanceText(lastWeek.distanceM)}`} />
        <Kpi label="Moving time" value={durationText(week.movingS)} note="this week" />
        <Kpi label="Activities" value={week.count} note="this week" />
        <Kpi label="All activities" value={activities.length.toLocaleString(LOCALE)} note={`${distanceText(total)} in all`} />
      </Kpis>
      <Card title="By sport" aside={`${activities.length} in all`}>
        <Facts facts={sports.map(bySport)} />
        {sports.some((row) => row.leftOut > 0) && <p className="ex-by-sport__foot">{LEFT_OUT_MARK} A load without the sets that had no usable weight.</p>}
      </Card>
    </aside>
  );

  return (
    <div className="ex__layout">
      <Zone2Panel weeks={weeks} target={answer.zone2Target} zones={answer.zones} />
      {narrow ? (
        <Disclosure label={weekInShort(week)} className="ex__fold">
          <GymPanel weeks={weeks} />
          {summaries}
        </Disclosure>
      ) : (
        <>
          <GymPanel weeks={weeks} />
          {summaries}
        </>
      )}
      {/* One Tab stop for the whole feed, on the activity last left (else the first); ↑↓, Home and End along it. */}
      <Stops as="section" ref={feed} className="ex__feed" aria-label="Activities, newest first" arrows="column" current={left ?? undefined} handle={cards}>
        {activities.length === 0 && <p className="ex__message">No workouts in the archive yet.</p>}
        {activities.map((activity) => (
          <ActivityCard key={activity.id} activity={activity} today={today} open={open(activity.id)} />
        ))}
      </Stops>
    </div>
  );
}

/** What a phone's fold over the week's summaries says: the week's gym sessions and distance, which it opens the rest of. */
export function weekInShort(week: WeekTotals): string {
  return `This week: ${week.gym.length} gym ${week.gym.length === 1 ? "session" : "sessions"}, ${distanceText(week.distanceM)}`;
}

/** The mark on a load that leaves sets out, which By sport's last line explains. */
const LEFT_OUT_MARK = "*";

/**
 * A sport's row in By sport: its sessions and its own measure (sportTotals), with a note on a hover, the focus or a
 * tap saying what it measures; a load with sets left out carries the mark the card's last line explains, and its note
 * says how many.
 */
function bySport(row: SportTotals): { key: string; value: ReactNode } {
  return {
    key: row.sport,
    value: (
      <Tip note={sportTotalsNote(row)} className="ex-by-sport">
        {sportTotalsText(row)}
        {row.leftOut > 0 && LEFT_OUT_MARK}
      </Tip>
    ),
  };
}

/** Whether an activity is a workout logged in Rituals alone: no copy recorded it. */
const loggedOnly = (activity: ActivitySummary) => activity.source === RITUALS_SOURCE;

/** An activity's minutes in zone 2 in words, and what says so. */
function zone2Text(zone2: Zone2): string {
  return `${minutesText(zone2.minutes)}${zone2.from === "rituals" ? ", as logged in Rituals" : ""}`;
}

/**
 * A Rituals log's words, an exercise a line with its sets, his words as written (a quotation over several lines kept
 * whole, its lines as he broke them); `compact` shows its first lines alone, for a card.
 */
function LogLines({ log, compact = false }: { log: RitualsLog; compact?: boolean }) {
  const lines = logLines(log.details);
  if (lines.length === 0) return compact ? null : <p className="ex__message">No details logged.</p>;
  const shown = compact ? lines.slice(0, 3) : lines;
  return (
    <ul className={`ex-log${compact ? " ex-log--compact" : ""}`}>
      {shown.map((line, i) => (
        <li key={i}>
          {line.kind === "exercise" ? (
            <>
              <span className="ex-log__name">{line.name}</span>
              {line.sets.map((set, j) => (
                <span key={j} className="ex-log__set">
                  <Figures>{set}</Figures>
                </span>
              ))}
            </>
          ) : (
            <>
              {line.label !== null && <span className="ex-log__name">{line.label}</span>}
              <span className={line.text.includes("\n") ? "ex-log__text ex-log__text--lines" : "ex-log__text"}>{line.text}</span>
            </>
          )}
        </li>
      ))}
      {compact && lines.length > shown.length && <li className="ex-log__more">and {lines.length - shown.length} more</li>}
    </ul>
  );
}

/** The stats an activity's card leads with: distance, pace or speed, moving time, and trusted average heart rate. */
function headline(activity: ActivitySummary): Array<{ label: string; value: string }> {
  return [
    { label: "Distance", value: distanceText(activity.distanceM) },
    { label: speedLabel(activity.family), value: speedText(activity.family, activity.movingS, activity.distanceM) },
    { label: "Time", value: durationText(activity.movingS) },
    { label: "Avg HR", value: activity.heartRate ? `${activity.heartRate.average} bpm` : "—" },
  ];
}

function ActivityCard({ activity, today, open }: { activity: ActivitySummary; today: string; open: (event: MouseEvent) => void }) {
  return (
    <article className="ex-card">
      <Stop
        as="a"
        stop={activity.id}
        data-activity={activity.id}
        className="ex-card__link"
        href={fitnessPath(activity.id)}
        onClick={open}
        aria-label={`${activity.title}, ${spanText(activity.start, activity.elapsedS, today)}`}
      />
      <header className="ex-card__head">
        <span className={`ex-sport ex-sport--${activity.family}`} aria-hidden="true">
          <Icon name={SPORT_ICONS[activity.family]} />
        </span>
        <div>
          <div className="ex-card__when">
            {spanText(activity.start, activity.elapsedS, today)}
            {activity.recorder && <> · {activity.recorder}</>}
          </div>
          <h3 className="ex-card__title">{activity.title}</h3>
        </div>
      </header>
      {loggedOnly(activity) ? (
        <>
          {activity.movingS !== null && (
            <dl className="ex-stats">
              <div>
                <dt>Time</dt>
                <dd>
                  <Figures display>{durationText(activity.movingS)}</Figures>
                </dd>
              </div>
            </dl>
          )}
          {activity.logged && <LogLines log={activity.logged} compact />}
        </>
      ) : (
        <dl className="ex-stats">
          {headline(activity).map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>
                <Figures display>{stat.value}</Figures>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {activity.zones.length > 0 && <ZoneLine zones={activity.zones} logged={activity.zonesBy === "logged"} />}
      {activity.thumb && (
        <div className="ex-card__route">
          <RouteThumb shape={activity.thumb} place={activity.map} label={`The route${activity.map ? ` on the map of ${regionName(activity.map.region)}` : "'s shape"}, ${distanceText(activity.distanceM)}`} />
        </div>
      )}
      <footer className="ex-card__foot">
        <span className="ex-chip">From {activity.source}</span>
        {activity.alsoIn.length > 0 && <span>also in {activity.alsoIn.join("; ")}</span>}
        {activity.zone2 && activity.zone2.minutes > 0 && <span className="ex-chip ex-chip--z2">Zone 2 · {zone2Text(activity.zone2)}</span>}
        {activity.cannabisAt !== null && <span className="ex-chip">Cannabis logged</span>}
        {activity.heartRateNote && <span className="ex-card__note">{activity.heartRateNote}</span>}
      </footer>
    </article>
  );
}

function ActivityPage({ id, summary, today, zones, arrived, back, onDeleted }: {
  id: string;
  summary: ActivitySummary | null;
  today: string;
  zones: ZoneSettings;
  /** Whether the page was come to from the feed (or by Back or Forward), not opened with the console: the focus is then the page's to place. */
  arrived: boolean;
  back: (event: MouseEvent) => void;
  onDeleted: (title: string) => (done: ActivityDeleted) => void;
}) {
  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Its playback, open when the address says &play=1, so Back closes it and a link opens it.
  const [playing, setPlaying] = useState(() => playOf(location.search));
  const pushed = useRef(false);
  const backLinkRef = useRef<HTMLAnchorElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const moved = () => setPlaying(playOf(location.search));
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, []);

  // Come to from the feed, the card pressed is gone and the focus with it: it starts on the way back, All activities
  // (and again when the page is drawn anew, loaded or failed, with the focus dropped on nothing in between).
  const loaded = failed ? "failed" : (detail ?? summary) ? "shown" : "loading";
  useLayoutEffect(() => {
    if (arrived && focusOnNothing()) backLinkRef.current?.focus({ preventScroll: true });
  }, [loaded]);

  // The playback closed (its ✕, Escape, the browser's Back): the focus back on Play back in 3D, once the page is drawn
  // without the playback and without the inertness its dialog gave the page, unless it has gone somewhere since. The
  // seam's dialog puts it back on what had the focus before it opened; this covers a press that did not focus the
  // button (Safari's) and a playback opened by its address.
  const wasPlaying = useRef(playing);
  useEffect(() => {
    const closed = wasPlaying.current && !playing;
    wasPlaying.current = playing;
    if (!closed) return;
    const frame = requestAnimationFrame(() => focusOnNothing() && playButton.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const play = () => {
    history.pushState(null, "", `${fitnessPath(id)}&play=1`);
    pushed.current = true;
    setPlaying(true);
  };
  const stopPlaying = () => {
    if (pushed.current) history.back();
    else history.replaceState(null, "", fitnessPath(id));
    pushed.current = false;
    setPlaying(false);
  };

  useEffect(() => {
    const abort = new AbortController();
    setDetail(null);
    setFailed(null);
    fetch(`${ACTIVITIES_API}/${encodeURIComponent(id)}`, { signal: abort.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as ActivityDetail & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
        setDetail(body);
      })
      .catch((error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, [id]);

  const shown = detail ?? summary;
  const backLink = (
    <a className="ex__back" href={fitnessPath()} onClick={back} ref={backLinkRef}>
      <Icon name="prev" /> All activities
    </a>
  );
  if (failed) return <>{backLink}<p className="ex__message">This activity is unavailable: {failed}</p></>;
  if (!shown) return <>{backLink}<p className="ex__message">Loading…</p></>;
  const hr = shown.heartRate;
  const stopped = shown.elapsedS !== null && shown.movingS !== null && shown.elapsedS - shown.movingS >= 30 ? shown.elapsedS - shown.movingS : null;
  const fastest = detail && fastestSplit(detail.splits);
  const whereFrom = detail && (
    <Card title="Where it came from" aside={detail.alsoIn.length > 0 ? `${detail.alsoIn.length + 1} copies` : "one copy"} className="ex-page__source">
      <Facts facts={sourceFacts(detail, zones)} />
      <DeleteActivity activity={detail} onDeleted={onDeleted(detail.title)} focusAfter={() => feedStop() ?? document.querySelector<HTMLElement>(".ex-delete__done")} />
    </Card>
  );
  const ritualsLog = detail?.logged && (
    <Card className="ex-page__log" title="Logged in Rituals" aside={detail.logged.title.toLowerCase() === detail.logged.type.toLowerCase() ? detail.logged.title : `${detail.logged.title} · ${detail.logged.type}`}>
      <LogLines log={detail.logged} />
    </Card>
  );
  return (
    <article className="ex-page">
      {backLink}
      <header className="ex-page__head">
        <span className={`ex-sport ex-sport--${shown.family} ex-sport--large`} aria-hidden="true">
          <Icon name={SPORT_ICONS[shown.family]} />
        </span>
        <div className="ex-page__heading">
          <div className="ex-card__when">
            {spanText(shown.start, shown.elapsedS, today)} · {shown.sport}
            {shown.recorder && <> · {shown.recorder}</>}
          </div>
          <h2 className="ex-page__title">{shown.title}</h2>
        </div>
        {detail?.route && detail.map && (
          <Button className="ex-play" onPress={play} ref={playButton}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
            Play back in 3D
          </Button>
        )}
      </header>
      {/* Six numbers on the page's six pairs of columns (two, logged only in Rituals, on its eight and four), so each edge
          between them is an edge of the cards below. */}
      <div className={`ex-page__numbers ex-page__numbers--${loggedOnly(shown) ? "two" : "six"}`}>
        <Kpis label="The activity's numbers">
          {loggedOnly(shown) ? (
            <>
              <Kpi label="Time" value={durationText(shown.movingS)} note={shown.movingS === null ? "no duration logged" : "as logged"} />
              <Kpi label="Zone 2" value={shown.zone2 ? Math.round(shown.zone2.minutes) : "—"} unit={shown.zone2 ? "min" : undefined} note={shown.zone2 ? "as logged in Rituals" : "none known"} />
            </>
          ) : (
            <>
              <Kpi label="Distance" {...valueAndUnit(distanceText(shown.distanceM))} />
              <Kpi label={speedLabel(shown.family)} {...valueAndUnit(speedText(shown.family, shown.movingS, shown.distanceM))} note={fastest ? `fastest km ${speedText(shown.family, fastest.seconds, fastest.distanceM)}` : undefined} />
              <Kpi label="Moving time" value={shown.movingS === null ? "—" : clockText(shown.movingS)} note={stopped === null ? "no stops" : `${durationText(stopped)} stopped`} />
              <Kpi label="Elapsed time" value={shown.elapsedS === null ? "—" : clockText(shown.elapsedS)} />
              <Kpi label="Avg heart rate" value={hr ? hr.average : "—"} unit={hr ? "bpm" : undefined} note={hr ? (hr.sensor ?? "chest strap") : (shown.heartRateNote ?? undefined)} />
              <Kpi label="Max heart rate" value={hr ? hr.maximum : "—"} unit={hr ? "bpm" : undefined} note={hr && detail?.minHeartRate != null ? `lowest ${detail.minHeartRate}` : undefined} />
            </>
          )}
        </Kpis>
      </div>
      {!detail ? (
        <p className="ex__message">Loading the route and heart rate…</p>
      ) : loggedOnly(detail) ? (
        // Only logged in Rituals: what it logged at the left, where it came from at the right, on the same twelve columns.
        <div className={`ex-page__body ex-page__body--log-only${detail.zonesBy === "logged" ? " ex-page__body--log-zones" : ""}`}>
          {detail.zonesBy === "logged" && (
            <Card title="Heart-rate zones" aside="as you logged it" className="ex-page__log-zones">
              <ZoneBars zones={detail.zones.map((zone) => ({ ...zone, time: zone.time === null ? null : `${Math.round((zoneSeconds(zone.time) ?? 0) / 60)} min` }))} />
              <p className="ex__message">As you logged it in Rituals: your estimate, not counted from heart rate{zones.starts ? `; zones by ${zones.source}` : ""}.</p>
            </Card>
          )}
          {ritualsLog}
          {whereFrom}
        </div>
      ) : (
        // In the order a phone reads them; on a wide page the drawings take eight columns of twelve at the left, what the
        // record says four at the right, and each row's cards end level (activity.css).
        <div className={`ex-page__body${detail.logged ? " ex-page__body--logged" : ""}`}>
          <Card title="Route" aside={!detail.route ? "none recorded" : detail.map ? `${regionName(detail.map.region)} · map kept on this Mac` : `its shape, north up · ${NO_MAP.toLowerCase()}`} className="ex-page__route">
            {detail.route ? (
              <div className={`ex-page__map${detail.map ? " ex-page__map--live" : ""}`}>
                <RouteMapLarge
                  shape={detail.route}
                  place={detail.map}
                  label={`The route${detail.map ? ` on the map of ${regionName(detail.map.region)}` : "'s shape"}: ${distanceText(detail.distanceM)}, ${Math.round(detail.route.width)} m east to west and ${Math.round(detail.route.height)} m north to south`}
                />
              </div>
            ) : (
              <p className="ex__message">This activity has no route: {shown.source === "Polar Flow's share page, by hand" ? "it was transcribed by hand" : "no GPS was recorded"}.</p>
            )}
          </Card>
          <Card title="Splits" aside={detail.splits.length > 0 ? "each km · moving time" : "none"} className="ex-page__splits">
            {detail.splits.length > 0 ? <SplitsTable splits={detail.splits} family={detail.family} zones={detail.zones} /> : <p className="ex__message">No distance over time to split by.</p>}
          </Card>
          {ritualsLog}
          <Card title="Heart rate" aside={hr ? `avg ${hr.average} · max ${hr.maximum} bpm` : "not shown"} className="ex-page__hr">
            {hr && detail.heartRateSeries.length > 1 ? (
              <HeartRateChart series={detail.heartRateSeries} average={hr.average} zones={detail.zones} />
            ) : (
              <p className="ex__message">{hr ? "Only a summary of the heart rate was kept: no samples to chart." : shown.heartRateNote}.</p>
            )}
          </Card>
          <Card title="Time in zones" aside={detail.zones.length > 0 ? (zonesByText(detail.zonesBy, zones) ?? "") : "none"} className="ex-page__zones">
            {detail.zones.length > 0 ? (
              <>
                <ZoneBars zones={detail.zones} />
                {detail.zonesBy === "polar" && <p className="ex__message">Polar's own zones: no samples to count from, or no zones set.</p>}
              </>
            ) : (
              <p className="ex__message">{hr ? "The recording keeps no zones." : shown.heartRateNote}.</p>
            )}
          </Card>
          {hasGarminAndPolar([detail.source, ...detail.alsoIn]) && (
            <div className="ex-page__compare">
              <CompareCard id={detail.id} />
            </div>
          )}
          {whereFrom}
        </div>
      )}
      {playing && detail?.route && detail.map && <Playback id={detail.id} onClose={stopPlaying} />}
    </article>
  );
}

/** A figure written with its unit ("5.57 km", "11:49 /km") as a KPI takes it: the figure, and its unit beside it. */
function valueAndUnit(text: string): { value: string; unit?: string } {
  const space = text.lastIndexOf(" ");
  return space < 0 ? { value: text } : { value: text.slice(0, space), unit: text.slice(space + 1) };
}

/** The fastest whole kilometre, when there are two or more to choose from. */
function fastestSplit(splits: readonly Split[]): Split | null {
  const whole = splits.filter((split) => split.distanceM >= 995 && split.seconds > 0);
  if (whole.length < 2) return null;
  return whole.reduce((best, split) => (split.seconds / split.distanceM < best.seconds / best.distanceM ? split : best));
}

/**
 * Where an activity came from, in short values for the page's narrow column: its source and other copies, what recorded
 * it, the heart rate trusted, whose zones, and its zone 2 only where the zones card does not already show it (a log's).
 */
function sourceFacts(detail: ActivityDetail, zones: ZoneSettings): Array<{ key: string; value: ReactNode }> {
  const hr = detail.heartRate;
  const zonesWord = detail.zonesBy === "archive" ? (zones.starts ? zones.source : "yours") : detail.zonesBy === "polar" ? "Polar's own" : detail.zonesBy === "logged" ? "your estimate in Rituals" : null;
  return [
    { key: "Shown from", value: detail.source },
    ...(detail.alsoIn.length > 0 ? [{ key: "Also in", value: detail.alsoIn.join("; ") }] : []),
    ...(loggedOnly(detail) ? [] : [{ key: "Recorded by", value: detail.recorder ?? "not said" }]),
    { key: "Heart rate", value: hr ? `${hr.sensor ?? "a chest strap"}, trusted` : (detail.heartRateNote ?? "none") },
    ...(zonesWord ? [{ key: "Zones", value: zonesWord }] : []),
    // Zone 2 counted from a heart rate is Time in zones', and logged zones are their own card's; else how it was counted.
    ...(detail.zone2?.from === "heart-rate" || detail.zonesBy === "logged"
      ? []
      : [
          {
            key: "Zone 2",
            value: !detail.zone2
              ? detail.logged ? "none counted: the log does not say how long and how much of it was zone 2" : "none counted: no zones from a heart rate you trust"
              : `${zone2Text(detail.zone2)}: no zones from a heart rate you trust, and the log puts ${Math.round((detail.logged?.zone2Share ?? 1) * 100)}% of its ${detail.logged?.minutes ?? "?"} min in zone 2`,
          },
        ]),
    ...(detail.cannabisAt !== null
      ? [{ key: "Cannabis", value: `logged at ${timeText(detail.cannabisAt.slice(11))}, which raises heart rate by itself${detail.zone2 ? "; its zone 2 still counts" : ""}` }]
      : []),
    ...(detail.link ? [{ key: "Polar's page", value: <a href={detail.link} target="_blank" rel="noreferrer">open</a> }] : []),
  ];
}
