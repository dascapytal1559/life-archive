// The Events page's Reconcile: what the day reconcile did each day (server/run.ts), and each day with a conflict still
// open, a day only its plans were run over (`reconcile plans`) among them. Once his journal for a day is filed,
// and at 06:00 as a backstop, the archive's AI reads his journal and this Mac's own models look at his photos: meal photos join the meal he
// described or logged that they match, else a meal of their own (titled by its time of day and the dish asked,
// "Lunch: noodle soup?"), each meal is timed by its first photo, his journal's word on his plans is kept, and photos
// taken during a workout, a plan, a hangout or a call join it. Each event shows here with its sources and how sure the
// reconcile is of it, and a photo joined by mistake is taken out here for good (a meal of photos alone left with none
// goes with it). What disagrees waits here for his answer (a meal: one meal or two; a plan: went or missed), and is made
// so as he answers. The same sources show in the event's drawer on the Events page (EntrySourcesShown, viewer.tsx's
// alongside).
//
// The events are ordinary events of his; each picture is the photos module's small picture of it, fetched at its
// address, which keeps the look in the trail; the browser keeps none.

import { useCallback, useEffect, useState } from "react";
import { Button, Figures, getUrl, LOCALE, Strip, timeText, type EntryKey } from "life-archive/sdk/viewer.ts";
import {
  dayPath, daysPath, entryPath, removeSourcePath, settleConflictPath,
  type Confidence, type ConflictAnswer, type ConflictShown, type DayRunShown, type EntrySources, type ReconcileDay, type ReconcileDays, type SourceShown,
} from "../wire.ts";
import "./reconcile.css";

/** "Sunday 30 November". */
const dayWords = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "1 photo", "4 photos". */
const many = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`;

/**
 * A day in a line: its run's counts, "8 photos gathered · 4 joined to meals · 1 meal from photos alone · 2 retimed by
 * photos", and how many of its conflicts wait for his answer now (`open`: not the run's count, which he may have settled
 * since); a day with no run of its own (its plans alone found a conflict) by that count alone.
 */
function dayLine(run: DayRunShown | null, open: number): string {
  const waiting = `${open} to settle`;
  if (run === null) return open > 0 ? `no run of its own yet · ${waiting}` : "no run of its own yet";
  const parts = [!run.pictures ? "run without photos (not loaded)" : run.unlooked === null ? `${many(run.photos, "photo")} gathered` : "photos not looked at: models missing", `journal: ${{ none: "none", day: "the day's", next: "the next morning's", both: "the day's and the next morning's" }[run.journals]}`];
  if (run.joined > 0) parts.push(`${run.joined} joined to meals`);
  if (run.made > 0) parts.push(`${many(run.made, "meal")} from your journal`);
  if (run.alone > 0) parts.push(`${many(run.alone, "meal")} from photos alone`);
  if (run.worded > 0) parts.push(`${many(run.worded, "meal")} given your journal's words`);
  if (run.retimed > 0) parts.push(`${run.retimed} retimed by photos`);
  if (run.corrected > 0) parts.push(`${run.corrected} retitled by your later words`);
  if (run.erased > 0) parts.push(`${many(run.erased, "meal")} it no longer logs erased`);
  if (run.planWords + run.inferred > 0) parts.push(`${many(run.planWords + run.inferred, "plan")} settled`);
  if (run.folded > 0) parts.push(`${many(run.folded, "plan")} folded into a hangout`);
  if (run.walks > 0) parts.push(`${many(run.walks, "walk")} confirmed by your journal`);
  if (run.attached > 0) parts.push(`${run.attached} photos attached to other events`);
  if (open > 0) parts.push(waiting);
  return parts.join(" · ");
}

/** How sure the reconcile is of an event, in words beside its title. */
const SURE: Record<Confidence, string> = { agree: "matches your words", "photos-only": "from photos alone", inferred: "from your data", words: "your words", conflict: "to settle" };

/** A photo of his library, by where his page fetches its small picture; a plain square when it is not loaded now. */
function Picture({ thumb, taken }: { thumb: string | null; taken: number }) {
  const when = timeText(taken);
  return thumb === null ? (
    <span className="reconcile-pic reconcile-pic--gone" title={`Taken ${when}; not in the photos loaded now`} />
  ) : (
    <img className="reconcile-pic" src={thumb} alt={`Photo taken ${when}`} loading="lazy" decoding="async" />
  );
}

/** POSTs `body` to `path`, answering what the server answered (the day again) or throwing its words. */
async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || answer === null) throw new Error(answer?.error ?? `${res.status} ${res.statusText}`);
  return answer;
}

/** A conflict awaiting his answer: what he said, what the data says, and his two answers. */
function Conflict({ one, busy, onAnswer }: { one: ConflictShown; busy: boolean; onAnswer: (answer: ConflictAnswer) => void }) {
  return (
    <section className="card reconcile-conflict" aria-label={`To settle: ${one.said}`}>
      <h3 className="reconcile-event__title">
        {one.said}
        <span className="reconcile-sure reconcile-sure--conflict">{SURE.conflict}</span>
      </h3>
      <p className="reconcile-note">{one.data}</p>
      {one.photos.length > 0 && (
        <div className="reconcile-row">
          {one.photos.map((photo) => (
            <figure key={photo.id} className="reconcile-photo">
              <Picture thumb={photo.thumb} taken={photo.taken} />
              <figcaption className="reconcile-photo__foot">{timeText(photo.taken)}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <div className="reconcile-answers">
        {one.answers.map(({ answer, label }) => (
          <Button key={answer} className="reconcile-act" label={label} disabled={busy} onPress={() => onAnswer(answer)}>
            {label.split(":")[0]}
          </Button>
        ))}
      </div>
    </section>
  );
}

/** The sources of an event that are not photos attached, a line each. */
function Sources({ sources }: { sources: readonly SourceShown[] }) {
  const said = sources.filter((one) => one.role !== "attached");
  if (said.length === 0) return null;
  return (
    <ul className="reconcile-sources" aria-label="Sources">
      {said.map((one) => (
        <li key={one.id}>{one.role === "time" ? "Time" : one.role === "place" ? "Place" : "What"} from {one.source}: {one.words}</li>
      ))}
    </ul>
  );
}

/** One day: what waits for his answer, then its events, each with its sources. */
function Day({ day: shown, onChanged }: { day: ReconcileDay; onChanged: (day: ReconcileDay) => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const act = (path: string, body: unknown) => {
    setBusy(true);
    setFailed(null);
    post<ReconcileDay>(path, body).then(onChanged, (error: Error) => setFailed(error.message)).finally(() => setBusy(false));
  };
  return (
    <div className="reconcile-day">
      <p className="reconcile-note">{shown.run?.error ? `The reconcile did not finish: ${shown.run.error}` : dayLine(shown.run, shown.conflicts.length)}</p>
      {failed && <p className="reconcile-note reconcile-note--bad" role="alert">{failed}</p>}
      {shown.conflicts.map((one) => (
        <Conflict key={one.id} one={one} busy={busy} onAnswer={(answer) => act(settleConflictPath(one.id), { answer })} />
      ))}
      {shown.events.length === 0 && <p className="reconcile-note">Nothing was filed or joined this day.</p>}
      {shown.events.map((event) => {
        const photos = event.sources.filter((one) => one.role === "attached" && one.photo !== null);
        return (
          <section key={`${event.entry.module}/${event.entry.origin}/${event.entry.nativeId}`} className="card reconcile-event" aria-label={event.label}>
            <h3 className="reconcile-event__title">
              {event.label}
              {event.at !== null && <span className="reconcile-event__time">{timeText(event.at)}</span>}
              {!event.there && <span className="reconcile-event__time">no longer on the calendar</span>}
              {event.confidence && <span className={`reconcile-sure reconcile-sure--${event.confidence}`}>{SURE[event.confidence]}</span>}
            </h3>
            <Sources sources={event.sources} />
            {photos.length > 0 && (
              <div className="reconcile-row">
                {photos.map((source) => (
                  <figure key={source.id} className="reconcile-photo">
                    <Picture thumb={source.photo!.thumb} taken={source.photo!.taken} />
                    <figcaption className="reconcile-photo__foot">
                      <span>{timeText(source.photo!.taken)}{source.how === "added" ? " · added by you" : ""}</span>
                      <Button className="reconcile-act" label={`Take the photo taken ${timeText(source.photo!.taken)} out of ${event.label}`} disabled={busy} onPress={() => act(removeSourcePath(source.id), {})}>
                        Take out
                      </Button>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The Reconcile view: the days it ran and the days with a conflict still open, the latest open. */
export function ReconcileView() {
  const [days, setDays] = useState<ReconcileDays | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [day, setDay] = useState<ReconcileDay | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    getUrl<ReconcileDays>(daysPath(), abort.signal).then(
      (answer) => {
        setDays(answer);
        setChosen((was) => was ?? answer.days[0]?.day ?? null);
      },
      (error: Error) => abort.signal.aborted || setFailed(error.message),
    );
    return () => abort.abort();
  }, []);
  useEffect(() => {
    if (chosen === null) return;
    const abort = new AbortController();
    setDay(null);
    getUrl<ReconcileDay>(dayPath(chosen), abort.signal).then(setDay, (error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, [chosen]);
  // His answer changes how many of the day's conflicts wait, in its button too.
  const changed = useCallback((next: ReconcileDay) => {
    setDay((was) => (was?.day === next.day ? next : was));
    setDays((was) => was && { ...was, days: was.days.map((one) => (one.day === next.day ? { ...one, open: next.conflicts.length } : one)) });
  }, []);

  if (failed) return <div className="reconcile"><p className="reconcile-note reconcile-note--bad">{failed}</p></div>;
  if (!days) return <div className="reconcile"><p className="reconcile-note">Loading…</p></div>;
  return (
    <div className="reconcile">
      <header className="reconcile-head">
        <h2 className="reconcile-head__title">Reconcile</h2>
        <p className="reconcile-note">
          {days.nightly
            ? "Once your journal for a day is filed, and at 6 am as a backstop, the archive works the day over: photos join the meals and events they show, your journal's meals are filed, each meal is timed by its first photo, your plans are settled by your words and your data, and a walk your phone recorded is confirmed when your journal says you walked. What disagrees waits here for your answer. Take out any photo that does not belong."
            : "The nightly reconcile is off: days run only by hand (npm run module -- reconcile day <day>) until it is switched on (npm run module -- reconcile nightly on)."}
        </p>
      </header>
      {days.days.length === 0 ? (
        <p className="reconcile-note">No day has been reconciled yet.</p>
      ) : (
        <>
          {/* One line however many days: longer than the page is wide, it scrolls sideways in the seam's strip. */}
          <Strip part="reconcile-days-strip">
            <nav className="reconcile-days" aria-label="Days">
              {days.days.map((one) => (
                <Button key={one.day} className="reconcile-days__day" pressed={one.day === chosen} label={`${dayWords(one.day)}: ${dayLine(one.run, one.open)}`} onPress={() => setChosen(one.day)}>
                  {dayWords(one.day)}
                </Button>
              ))}
            </nav>
          </Strip>
          {day ? <Day day={day} onChanged={changed} /> : <p className="reconcile-note">Loading…</p>}
        </>
      )}
    </div>
  );
}

/** The sources of one event, under its fields in its drawer: its photos and what it was filed or timed from; nothing where there are none. */
export function EntrySourcesShown({ entry }: { entry: EntryKey }) {
  const [shown, setShown] = useState<EntrySources | null>(null);
  const path = entryPath(entry);
  useEffect(() => {
    const abort = new AbortController();
    setShown(null);
    getUrl<EntrySources>(path, abort.signal).then(setShown, () => undefined);
    return () => abort.abort();
  }, [path]);
  if (!shown || shown.sources.length === 0) return null;
  const photos = shown.sources.filter((one) => one.role === "attached" && one.photo !== null);
  return (
    <section className="reconcile-event reconcile-event--drawer" aria-label="Sources">
      <h3 className="reconcile-event__label c-label">
        Sources{" "}
        <span className="reconcile-event__time">
          <Figures>{shown.sources.length}</Figures>
        </span>
      </h3>
      <Sources sources={shown.sources} />
      {photos.length > 0 && (
        <div className="reconcile-row">
          {photos.map((source) => (
            <Picture key={source.id} thumb={source.photo!.thumb} taken={source.photo!.taken} />
          ))}
        </div>
      )}
    </section>
  );
}
