// The attached photos as the owner sees them (viewer.tsx's `alongside`): a row of them under an entry's fields in its
// drawer, and under a day on the Events calendar and the Journal page (the day's own photos, then each entry's on it,
// named by its kind and time). Each is its smaller version, with his words for it (its caption) under it when he gave
// any, (the original where none can be made, a HEIC that Safari
// shows and another browser may not: then its name); a press opens it over the page at its full size, with its facts
// and the photos beside it a step away. A part with no photos draws nothing, so a day or an entry without any is as it
// was. Read only, on a phone as on a desk: photos are attached by agents, and taken out by them on his word.

import { useEffect, useState } from "react";
import { Button, Dialog, Figures, getUrl, Icon, IN_DEMO, LOCALE, timeText, type EntryKey } from "life-archive/sdk/viewer.ts";
import { dayUrl, entryUrl, fullUrl, smallUrl, type PhotoFacts, type PhotosAnswer } from "../wire.ts";
import "./photos.css";

/** The photos at `url`, read as the part is drawn and again when it changes; null until read, and none when they cannot be (a demo, the module off). */
function usePhotos(url: string): PhotoFacts[] | null {
  const [photos, setPhotos] = useState<PhotoFacts[] | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setPhotos(null);
    getUrl<PhotosAnswer>(url, abort.signal).then(
      (answer) => setPhotos(answer.photos),
      () => abort.signal.aborted || setPhotos([]),
    );
    return () => abort.abort();
  }, [url]);
  return photos;
}

/** A kind of the calendar's rows as words: "workout", "ritual habit", "logbook entry". */
const kindWords = (kind: string): string => kind.replace(/_/g, " ");

/** What a group of a day's photos is attached to: "The day", or the entry's kind and time ("Workout · 7:10 am"). */
function groupLabel(photo: PhotoFacts): string {
  if ("day" in photo.to) return "The day";
  const now = photo.to.now;
  if (!now) return "An entry no longer on the calendar";
  const words = kindWords(now.kind);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${now.timed ? ` · ${timeText(now.at)}` : ""}`;
}

/** The key a photo's group goes by: the day's, or its entry's; an entry that has gone goes apart from one on the calendar now, which may have been given its key. */
const groupKey = (photo: Pick<PhotoFacts, "to">): string => ("day" in photo.to ? "day" : `${photo.to.now ? "now" : "gone"}\n${photo.to.entry.module}\n${photo.to.entry.origin}\n${photo.to.entry.nativeId}`);

/** "3.2 MB", "840 KB". */
function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(LOCALE)} KB`;
}

/** When it was taken, as words: "20 Nov 2026, 8:12 am" (its own clock's, when it gives no offset). */
function takenText(taken: string): string {
  const offset = /[+-]\d{2}:\d{2}$|Z$/.test(taken);
  const ms = Date.parse(offset ? taken : `${taken}Z`);
  if (Number.isNaN(ms)) return taken;
  return new Date(ms).toLocaleString(LOCALE, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", ...(offset ? {} : { timeZone: "UTC" }) });
}

/** When a photo was taken and where that came from: "Taken 30 Nov 2026, 9:59 pm (from Photos)" when the file said nothing and Photos' record did. */
function takenLine(photo: PhotoFacts): string {
  if (photo.takenAt === null) return "No time it was taken";
  return `Taken ${takenText(photo.takenAt)}${photo.takenFrom === "photos" ? " (from Photos)" : ""}`;
}

/**
 * Where a photo is shown at its full size: its original, or in the public demo its smaller version, which is all the
 * demo keeps (an original carries its camera's EXIF, which the demo's check refuses: ../server/demoRecord.ts).
 */
const fullShown = (id: number): string => (IN_DEMO ? smallUrl(id) : fullUrl(id));

/** One photo in a row: its smaller version, else its original, else its name; its caption under it. */
function Thumb({ photo, onOpen }: { photo: PhotoFacts; onOpen: () => void }) {
  const [src, setSrc] = useState<"small" | "full" | "none">("small");
  return (
    <div className="eph-photo">
      <Button className="eph-thumb" label={`Open ${photo.caption ?? photo.name}${photo.takenAt ? `, taken ${takenText(photo.takenAt)}` : ""}`} onPress={onOpen}>
        {src === "none" ? (
          <span className="eph-thumb__name">{photo.name}</span>
        ) : (
          <img
            className="eph-thumb__img"
            src={src === "small" ? smallUrl(photo.id) : fullShown(photo.id)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setSrc((was) => (was === "small" ? "full" : "none"))}
          />
        )}
      </Button>
      {photo.caption !== null && (
        <p className="eph-photo__caption" aria-hidden="true">
          {photo.caption}
        </p>
      )}
    </div>
  );
}

/** The photo `at` of `photos` over the page, at its full size, with its facts; ← and → step along them. */
function Viewer({ photos, at, onAt, onClose }: { photos: readonly PhotoFacts[]; at: number; onAt: (at: number) => void; onClose: () => void }) {
  const photo = photos[at]!;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photo.id]);
  const step = (by: number) => onAt((at + by + photos.length) % photos.length);
  return (
    <Dialog open label={photo.caption ?? photo.name} part="entry-photo" closeOnOutsidePress onClose={onClose}>
      <div
        className="eph-view"
        onKeyDown={(event) => {
          if (photos.length < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          event.preventDefault();
          step(event.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        <header className="eph-view__head">
          <div className="eph-view__title">
            <b>{photo.caption ?? photo.name}</b>
            <span>
              {[...(photo.caption === null ? [] : [photo.name]), takenLine(photo), sizeText(photo.bytes), `attached by ${photo.attachedBy}`].join(" · ")}
            </span>
          </div>
          {photos.length > 1 && (
            <>
              <Button className="eph-view__step" label="The photo before" onPress={() => step(-1)}>
                <Icon name="prev" />
              </Button>
              <span className="eph-view__count">
                {at + 1} of {photos.length}
              </span>
              <Button className="eph-view__step" label="The photo after" onPress={() => step(1)}>
                <Icon name="next" />
              </Button>
            </>
          )}
          {/* Saved, never opened in a new tab: a home-screen app has no tabs and no way back from one (docs/console.md's "The shell"). */}
          {!IN_DEMO && (
            <a className="eph-view__original" href={fullUrl(photo.id)} download>
              <Icon name="out" />
              Original
            </a>
          )}
          <Button className="eph-view__close" label="Close" onPress={onClose}>
            <Icon name="close" />
          </Button>
        </header>
        <div className="eph-view__frame">
          {failed ? (
            <p className="eph-view__note">This browser cannot show a {photo.type.replace("image/", "").toUpperCase()} picture; Safari can, and Original saves it.</p>
          ) : (
            <img className="eph-view__img" src={fullShown(photo.id)} alt={photo.caption ?? photo.name} onError={() => setFailed(true)} />
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** Photos in groups (one group for an entry's own), each with its heading where there are several kinds of thing. */
function Photos({ photos, title, grouped }: { photos: readonly PhotoFacts[]; title: string; grouped: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const groups: Array<{ key: string; label: string; items: Array<{ photo: PhotoFacts; at: number }> }> = [];
  photos.forEach((photo, at) => {
    const key = groupKey(photo);
    const group = groups.find((g) => g.key === key) ?? (groups.push({ key, label: groupLabel(photo), items: [] }), groups.at(-1)!);
    group.items.push({ photo, at });
  });
  return (
    <section className="eph" aria-label={title}>
      <h3 className="eph__title c-label">
        {title}{" "}
        <span className="eph__count">
          <Figures>{photos.length}</Figures>
        </span>
      </h3>
      {groups.map((group) => (
        <div key={group.key} className="eph__group">
          {grouped && <div className="eph__label">{group.label}</div>}
          <div className="eph__row">
            {group.items.map(({ photo, at }) => (
              <Thumb key={photo.id} photo={photo} onOpen={() => setOpen(at)} />
            ))}
          </div>
        </div>
      ))}
      {open !== null && open < photos.length && <Viewer photos={photos} at={open} onAt={setOpen} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** The photos attached to one entry of the calendar, under its fields in its drawer. */
export function EntryPhotos({ entry }: { entry: EntryKey }) {
  const photos = usePhotos(entryUrl(entry));
  if (!photos || photos.length === 0) return null;
  return <Photos photos={photos} title="Photos" grouped={false} />;
}

/** The photos of a day (its own, then its entries'), under the day on the Events calendar and the Journal page. */
export function DayPhotos({ day }: { day: string }) {
  const photos = usePhotos(dayUrl(day));
  if (!photos || photos.length === 0) return null;
  const grouped = new Set(photos.map(groupKey)).size > 1 || photos.some((photo) => "entry" in photo.to);
  return <Photos photos={photos} title="Photos of the day" grouped={grouped} />;
}
