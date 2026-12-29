// The Photos page: one view, the Cloud. Every photo of the library is a particle, and the same particles are arranged
// three ways (viewer/layouts.ts): the years as rings, the world as a globe, and by colour. From far a particle is a dot,
// close in it is its picture, and a tap opens the photo's card, which fetches it at full size, live, from Photos.
//
// The page reads two things apart (wire.ts): the index, which is facts, and the pictures, which are sensitive and are
// answered to the archive's own pages, his own. Nothing here keeps a picture: each is asked of the
// server as it is drawn, and the server holds them in memory alone, loading them by itself as it starts and every 15
// minutes after. While none is shown the page says how that load is getting on: under way, waiting for its owner to
// let it into Photos, or failed, why, and what to do.
//
// Its controls are the seam's (sdk/viewer.ts): Arrange by is a segmented control (one Tab stop, the arrows choosing,
// 1 to 3 from anywhere); the page's keys (1 to 3, + and −, Escape) give way to a control or a layer that has the key
// (pageKey), but for the photo's card, which is the page's own; the card is a sheet beside the Cloud (at its side on a
// desk, from its foot on a phone), the focus going into it as it opens and back as it closes; the note under the
// pointer is a pointer tip, hidden from a screen reader, since the card says all it says a tap away.
//
// The Cloud is one Tab stop, operated rather than looked at (an application of its own keys, its keys said to a screen
// reader): ← and → step to the photo before and after in time, whatever the arrangement; ↑ and ↓ to the photo nearest a
// year earlier and later; Home and End to the first and the last (order.ts's timeOrder and stepped, an order worked
// out once a load, so a held key stays cheap). The first key lands on the photo drawn nearest the middle. The Cloud rings the
// photo the keyboard is on and brings it into view, its spin resting meanwhile, and the note shows beside it; a line
// only a screen reader hears says it ("Photo, Tue 3 Mar 2024, Sample City, 214 of 6,012") once the keys rest. Enter or
// Space opens its card, as a press on it does; with a card open ← and → step to the next photo's card; the card closing
// gives the focus back to the Cloud, still on that photo. A key the Cloud used is not also the page's.
//
// Its colours are the skin's (photos.tokens.css, read where the Cloud sits: CLOUD_COLOURS, CLOUD_NUMBERS), handed to it
// as a palette again whenever the look or the skin changes.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Button, IN_DEMO, LOCALE, PointerTip, Segmented, Sheet, pageKey, useColours, useNumbers, usePointerTip, type View } from "life-archive/sdk/viewer.ts";
import { ATLAS_PER_PAGE, atlasPath, coloursPath, fullPath, indexPath, KINDS, thumbPath, type PhotosIndex } from "../wire.ts";
import { Cloud, CLOUD_COLOURS, CLOUD_NUMBERS, cloudPalette } from "./cloud.ts";
import { ARRANGEMENTS, type Arrangement, type LayoutInput } from "./layouts.ts";
import { isStepKey, stepped, timeOrder, type TimeOrder } from "./order.ts";
import "./photos.tokens.css";
import "./photos.css";

/** The Photos aspect's key in the registry. */
export const PHOTOS_ASPECT = "photos";

export function photosViews(): View[] {
  return [
    {
      key: "photos-cloud",
      label: "Cloud",
      aspects: [PHOTOS_ASPECT],
      section: "cloud",
      blurb: "Every photo of the library as one particle: by the years, on a globe, or by colour.",
      fill: true,
      component: () => <CloudView />,
    },
  ];
}

const WORDS: Record<Arrangement, { name: string; as: string; says: [string, string] }> = {
  rings: { name: "Rings", as: "as rings, a year each", says: ["Each dot is one photo.", "A ring is a year, the oldest in the middle. January is at the top, so the same week of every year sits on one spoke. A busy day stands tall."] },
  globe: { name: "Globe", as: "on a globe, by where they were taken", says: ["Where they were taken.", "A tower is one part of the world, taller with more photos, the newest at the top. The ring in orbit holds the photos with no location."] },
  colour: { name: "Colour", as: "by colour", says: ["The whole library by colour.", "Hue goes round, strong colour sits outside, and black to white runs up the middle."] },
};

/** The widths at which the card rises from the Cloud's foot (cloud.ts's PHONE, and photos.css's break). */
const PHONE = "(max-width: 899px)";

/** The edge the card comes from at the screen's width now (PHONE), following it as it changes. */
function useCardSide(): "right" | "bottom" {
  const [phone, setPhone] = useState(() => typeof matchMedia === "function" && matchMedia(PHONE).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia(PHONE), change = () => setPhone(query.matches);
    change();
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return phone ? "bottom" : "right";
}

const count = (n: number) => n.toLocaleString(LOCALE);

/** The arrangement the address asks for, else the first. */
function viewInAddress(allowed: readonly Arrangement[]): Arrangement {
  const asked = new URLSearchParams(location.search).get("view") as Arrangement | null;
  return asked && allowed.includes(asked) ? asked : allowed[0]!;
}

function keepInAddress(view: Arrangement): void {
  const query = new URLSearchParams(location.search);
  query.set("view", view);
  history.replaceState(history.state, "", `${location.pathname}?${query}`);
}

interface Loaded {
  readonly index: PhotosIndex;
  readonly colours: Uint8Array | null;
}

/**
 * The index, asked again every few seconds while nothing is loaded or a load is under way, now and then after, and at
 * once when `again` is called (the pictures asked for were of a load no longer shown).
 */
function usePhotos(): { loaded: Loaded | null; index: PhotosIndex | null; error: string | null; again: () => void } {
  const [index, setIndex] = useState<PhotosIndex | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef("");
  const askNow = useRef<() => void>(() => {});
  useEffect(() => {
    let stopped = false, timer = 0, asking = false, soon = false;
    const next = (ms: number) => { asking = false; if (!stopped) timer = window.setTimeout(ask, soon ? 0 : ms); soon = false; };
    const ask = async () => {
      asking = true;
      try {
        const answer = await fetch(indexPath());
        const got = (await answer.json()) as PhotosIndex & { error?: string };
        if (!answer.ok) throw new Error(got.error ?? `the archive answered ${answer.status}`);
        if (stopped) return;
        setIndex(got); setError(null);
        if (got.source !== "none" && got.version !== shown.current) {
          let colours: Uint8Array | null = null;
          if (got.colour) {
            const bytes = await fetch(coloursPath(got.version));
            // Another load ended since the index was asked for: ask again.
            if (bytes.status === STALE) return next(0);
            if (bytes.ok) colours = new Uint8Array(await bytes.arrayBuffer());
          }
          if (stopped) return;
          shown.current = got.version;
          setLoaded({ index: got, colours });
        }
        if (got.source === "none") { shown.current = ""; setLoaded(null); }
        next(got.source === "none" || got.loading ? 2500 : 30_000);
      } catch (failed) {
        if (stopped) return;
        setError((failed as Error).message);
        next(5000);
      }
    };
    askNow.current = () => {
      if (stopped) return;
      if (asking) { soon = true; return; }
      clearTimeout(timer); timer = window.setTimeout(ask, 0);
    };
    void ask();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  const again = useCallback(() => askNow.current(), []);
  return { loaded, index, error, again };
}

/** What the server answers a picture asked for by a load no longer shown (or when none is). */
const STALE = 409;

/** What a screen reader hears of the photo the keyboard is on: what it is, when, where, and its place in the count. */
export function pointText(index: PhotosIndex, order: TimeOrder, slot: number): string {
  const place = placeText(index, slot);
  return [kindText(index, slot), whenText(index, slot, false), place, `${count(order.place[slot]! + 1)} of ${count(order.slots.length)}`].filter(Boolean).join(", ");
}

/** How long the keys rest before the photo they reached is said (so a held key does not chatter), in ms. */
export const SAY_AFTER = 300;

function CloudView() {
  const { loaded, index, error, again } = usePhotos();
  if (loaded) return <CloudStage key={loaded.index.version} loaded={loaded} loading={index?.loading ?? null} load={index?.load ?? null} stale={again} />;
  return (
    <div className="photos photos-empty">
      {index === null ? <p className="photos-quiet">{error ?? "Asking for the photos…"}</p> : <LoadState index={index} error={error} />}
    </div>
  );
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });

/** What the page says while no photos are shown: how the archive's own load is getting on, and what to do when it cannot. */
export function LoadState({ index, error }: { index: PhotosIndex; error: string | null }) {
  const { load, loading } = index;
  const asking = load.state === "asking", failed = load.state === "failed";
  return (
    <div className="photos-how">
      <h2>{asking ? "Photos needs your answer on the Mac" : failed ? "The photos could not be loaded" : "Loading your photos"}</h2>
      {asking ? <p className="photos-ask">macOS is asking: “Life Archive Photos” would like to access your Photos. Click Allow, and they load straight after.</p> : null}
      {failed ? <p className="photos-why">{load.error}</p> : null}
      {loading ? <p className="photos-progress">{count(loading.done)} of {count(loading.total)}</p> : null}
      <p>The archive keeps no pictures of its own. It links to your Photos library and holds the small pictures in the server's memory only, loading them when first opened after a restart (about a minute) and refreshing every 15 minutes after.</p>
      {failed && load.nextAt !== null ? <p className="photos-quiet">It tries again at {clock(load.nextAt)}.</p> : null}
      {!failed && !asking ? <p className="photos-quiet">This page shows them as soon as they are in.</p> : null}
      {error ? <p className="photos-quiet">{error}</p> : null}
    </div>
  );
}

function CloudStage({ loaded, loading, load, stale }: { loaded: Loaded; loading: PhotosIndex["loading"]; load: PhotosIndex["load"] | null; stale: () => void }) {
  const { index, colours } = loaded;
  const allowed = useMemo(() => ARRANGEMENTS.filter((name) => name !== "colour" || colours !== null), [colours]);
  const [view, setView] = useState<Arrangement>(() => viewInAddress(allowed));
  const [chosen, setChosen] = useState(-1);
  const tip = usePointerTip<number>();
  const side = useCardSide();
  const [close, setClose] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const surface = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), labels = useRef<HTMLDivElement>(null), near = useRef<HTMLDivElement>(null), ring = useRef<HTMLDivElement>(null);
  const cloud = useRef<Cloud | null>(null);

  const input = useMemo<LayoutInput>(() => ({ taken: index.taken, zone: index.zone, lat: index.lat, lon: index.lon, placeName: index.place.map((at) => (at >= 0 ? index.places[at]! : null)), colours }), [index, colours]);
  const order = useMemo(() => timeOrder(index.taken), [index]);
  /** The photo the keyboard is on (-1 before a key), and the photo whose card is open (-1 for none), for the handlers. */
  const cursor = useRef(-1), chosenNow = useRef(chosen);
  chosenNow.current = chosen;

  // The skin's colours where the Cloud sits, read again as the look or the skin changes; each new palette told to it.
  const skinColours = useColours(canvas, CLOUD_COLOURS), skinNumbers = useNumbers(canvas, CLOUD_NUMBERS);
  const palette = useMemo(() => (skinColours && skinNumbers ? cloudPalette(skinColours, skinNumbers) : null), [skinColours, skinNumbers]);
  const paletteNow = useRef(palette);
  paletteNow.current = palette;

  useEffect(() => {
    if (!surface.current || !canvas.current || !labels.current || !near.current || !ring.current) return;
    try {
      const pages = Array.from({ length: Math.ceil(index.taken.length / ATLAS_PER_PAGE) }, (_, page) => atlasPath(page, index.version));
      cloud.current = new Cloud(
        { surface: surface.current, canvas: canvas.current, labels: labels.current, near: near.current, ring: ring.current },
        { input, pages, thumb: (slot) => thumbPath(slot, index.version) },
        { chosen: (slot) => { if (slot >= 0) cursor.current = slot; setChosen(slot); }, hovered: (slot, x, y) => note(slot, x, y), close: setClose, pointed: (slot, x, y) => note(slot, x, y) },
        view,
      );
      if (paletteNow.current) cloud.current.setPalette(paletteNow.current);
    } catch (error) {
      setFailed((error as Error).message);
    }
    return () => { cloud.current?.destroy(); cloud.current = null; };
    // The Cloud is made once for a load; the palette and the arrangement are told to it as they change, below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, index.version]);
  useEffect(() => { if (palette) cloud.current?.setPalette(palette); }, [palette]);

  const show = useCallback((next: Arrangement) => { setView(next); keepInAddress(next); cloud.current?.show(next); }, []);
  // The keyboard is on a card's photo while it is open (a tap, Enter and the arrows each put it there), so the keyboard's
  // focus coming back to the Cloud as the card closes finds it on that photo (onFocus); a pointer's focus leaves it be.
  const closeCard = useCallback(() => { chosenNow.current = -1; setChosen(-1); cloud.current?.mark(-1); }, []);
  // A photo under the pointer, or the keyboard's, told in the canvas's own pixels, is noted at that point of the window.
  function note(slot: number, x: number, y: number) {
    const box = canvas.current?.getBoundingClientRect();
    if (slot < 0 || !box) tip.hide();
    else tip.show(slot, { x: box.left + x, y: box.top + y });
  }

  // What a screen reader hears of the photo the keyboard reached, once the keys rest.
  const [said, setSaid] = useState("");
  const sayTimer = useRef(0);
  useEffect(() => () => clearTimeout(sayTimer.current), []);
  /** The keyboard to photo `slot`: the Cloud points at it, or, with a card open, the card is now its; said once the keys rest. */
  const go = (slot: number) => {
    cursor.current = slot;
    if (chosenNow.current >= 0) { chosenNow.current = slot; setChosen(slot); cloud.current?.mark(slot); }
    else cloud.current?.point(slot);
    clearTimeout(sayTimer.current);
    sayTimer.current = window.setTimeout(() => setSaid(pointText(index, order, slot)), SAY_AFTER);
  };
  /** Where the keyboard starts: the photo drawn nearest the middle, else the first. */
  const start = () => { const middle = cloud.current?.middle() ?? -1; return middle >= 0 ? middle : (order.slots[0] ?? -1); };
  // The Cloud's own keys: a key it used is marked so (preventDefault), and is then not the page's (pageKey).
  const onCloudKey = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || order.slots.length === 0) return;
    const key = event.key, from = cursor.current;
    // The first key lands where the keyboard starts, but Home and End, which go to their end from anywhere.
    if (isStepKey(key)) go(from >= 0 || key === "Home" || key === "End" ? stepped(order, index.zone, Math.max(0, from), key) : start());
    else if (key === "Enter" || key === " ") {
      if (from < 0) go(start());
      else if (chosenNow.current !== from) { chosenNow.current = from; setChosen(from); cloud.current?.mark(from); }
    } else return;
    event.preventDefault();
  };
  // A card opening puts the note away (the Cloud tells no hover while one is open).
  useEffect(() => { if (chosen >= 0) tip.hide(); }, [chosen, tip]);
  // The page's keys (pageKey: none a control used, or pressed in a field or a layer). The card is the page's own: its
  // keys are the page's too (a digit pressed after a tap on a photo, which put the focus in the card, still arranges
  // the Cloud), but for Escape, which is the card's to close itself by; those of any other layer, Jump to's among them,
  // are not. Heard on the document from the page's first drawing, as the calendar's are: before the library's own
  // listener of a card opened since, which marks an Escape pressed beside the card as used without closing it.
  const onKey = (event: KeyboardEvent) => {
    const card = surface.current?.querySelector(`[data-part="${CARD}"]`) ?? null;
    const key = pageKey(event, card);
    if (key === "Escape" && card?.contains(event.target as Node)) return;
    const n = key !== null && /^[1-9]$/.test(key) ? Number(key) : 0;
    if (n >= 1 && n <= allowed.length) show(allowed[n - 1]!);
    else if (key === "Escape") closeCard();
    // With a card open (and the key not the Cloud's own, nor a control's), ← and → step to the next photo's card.
    else if ((key === "ArrowLeft" || key === "ArrowRight") && chosenNow.current >= 0) go(stepped(order, index.zone, chosenNow.current, key));
    else if (key === "+" || key === "=") cloud.current?.zoomBy(0.7);
    else if (key === "-") cloud.current?.zoomBy(1.4);
    else return;
    event.preventDefault();
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyRef.current(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  const left = index.leftOut, out = left.screenshots + left.savedByChat + left.savedBySocial + left.hidden + left.videos + left.noThumbnail;
  const kind = chosen >= 0 ? kindText(index, chosen) : "";
  const keysSaid = useId();
  return (
    <div className="photos" ref={surface}>
      {/* One Tab stop, operated by its own keys (onCloudKey), said to a screen reader; the focus comes back to it as a card closes. */}
      <canvas
        ref={canvas}
        className="photos-canvas"
        tabIndex={0}
        role="application"
        aria-roledescription="photo cloud"
        aria-label={`${count(index.taken.length)} photos ${WORDS[view].as}`}
        aria-describedby={keysSaid}
        onKeyDown={onCloudKey}
        onFocus={(event) => { if (event.currentTarget.matches(":focus-visible") && cursor.current >= 0 && chosenNow.current < 0) cloud.current?.point(cursor.current); }}
        onBlur={() => cloud.current?.point(-1)}
      />
      {/* Unseen: the Cloud's keys, and the photo the keyboard reached, for a screen reader alone. */}
      <p id={keysSaid} className="photos-unseen">← and → step through the photos in time, ↑ and ↓ a year back and on, Home and End go to the first and the last, and Enter or Space opens the photo.</p>
      <p className="photos-unseen" role="status">{said}</p>
      <div ref={labels} className="photos-labels" />
      <div ref={near} className="photos-near" />
      <div ref={ring} className="photos-ring" />
      <div className="photos-hud">
        <Segmented
          label="Arrange by"
          part="photos-seg"
          segments={allowed.map((name, at) => ({ key: name, label: WORDS[name].name, shortcut: String(at + 1) }))}
          chosen={view}
          onChoose={(next) => show(next as Arrangement)}
        />
        <p className="photos-say" style={{ opacity: close ? 0 : 1 }}><b>{WORDS[view].says[0]}</b> {WORDS[view].says[1]}</p>
      </div>
      <p className="photos-note">
        {count(index.taken.length)} photos
        {out > 0 ? ` · ${count(out)} left out` : ""}
        {loading ? ` · loading new photos: ${count(loading.done)} of ${count(loading.total)}` : ""}
        {load?.state === "asking" ? " · waiting for your answer on the Mac about Photos" : ""}
        {load?.state === "failed" ? ` · not brought up to date: ${load.error ?? ""}` : ""}
      </p>
      {/* Each can always act (the Cloud stops at its nearest and furthest by itself), so none is ever disabled. */}
      <div className="photos-zoom">
        <Button label="Closer" aria-keyshortcuts="+" onPress={() => cloud.current?.zoomBy(0.6)}>+</Button>
        <Button label="Further" aria-keyshortcuts="-" onPress={() => cloud.current?.zoomBy(1.7)}>−</Button>
        <Button label="Show it all" onPress={() => cloud.current?.fit()}>⤢</Button>
      </div>
      <PointerTip handle={tip} className="photos-tip" gap={12}>
        {(slot) => <>{whenText(index, slot, false)}<small>{placeText(index, slot)}</small></>}
      </PointerTip>
      {chosen >= 0 ? (
        <Sheet open title={kind} side={side} part={CARD} onClose={closeCard}>
          <PhotoCard index={index} slot={chosen} stale={stale} />
        </Sheet>
      ) : null}
      {failed ? <p className="photos-failed">{failed}</p> : null}
    </div>
  );
}

/** The card's part name (photos.css draws it). */
const CARD = "photos-card";

/** What photo `slot` is, in words: its card's name, and its "What". */
function kindText(index: PhotosIndex, slot: number): string {
  const kind = KINDS[index.kind[slot]!];
  return kind === "video" ? "Video" : kind === "live" ? "Live Photo" : "Photo";
}

/** When photo `slot` was taken, by its camera's own clock when it kept one. */
function whenText(index: PhotosIndex, slot: number, withTime: boolean): string {
  const zone = index.zone[slot] ?? null, at = new Date(index.taken[slot]! + (zone ?? 0) * 60_000);
  const day = at.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short", year: "numeric", ...(zone !== null ? { timeZone: "UTC" } : {}) });
  return withTime ? `${day} · ${at.toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit", ...(zone !== null ? { timeZone: "UTC" } : {}) })}` : day;
}

function placeText(index: PhotosIndex, slot: number): string {
  const at = index.place[slot]!;
  return at >= 0 ? index.places[at]! : index.lat[slot] === null ? "No location" : "";
}

/**
 * What a photo's card holds, in the seam's sheet (its name the photo's kind, its ✕ over the picture; photos.css): its
 * small picture at once, then the photo at full size as Photos hands it over; and what is known of it.
 */
function PhotoCard({ index, slot, stale }: { index: PhotosIndex; slot: number; stale: () => void }) {
  const [full, setFull] = useState<{ url: string } | { error: string } | null>(null);
  useEffect(() => {
    let stopped = false, url: string | null = null;
    setFull(null);
    // The public demo keeps each painted stand-in at its small size alone (../server/demoRecord.ts): nothing to fetch.
    if (IN_DEMO) return;
    void (async () => {
      try {
        const answer = await fetch(fullPath(slot, index.version));
        if (answer.status === STALE && !stopped) stale();
        if (!answer.ok) throw new Error(((await answer.json().catch(() => ({}))) as { error?: string }).error ?? `the archive answered ${answer.status}`);
        url = URL.createObjectURL(await answer.blob());
        if (stopped) URL.revokeObjectURL(url);
        else setFull({ url });
      } catch (failed) {
        if (!stopped) setFull({ error: (failed as Error).message });
      }
    })();
    return () => { stopped = true; if (url) URL.revokeObjectURL(url); };
  }, [slot, index.version, stale]);
  const lat = index.lat[slot] ?? null, lon = index.lon[slot] ?? null, place = placeText(index, slot), camera = index.camera[slot]!, from = index.from[slot]!;
  const tall = index.height[slot]! > index.width[slot]!;
  return (
    <>
      <div className={`photos-picture${tall ? " tall" : ""}`}>
        <img src={full && "url" in full ? full.url : thumbPath(slot, index.version)} alt="" draggable={false} />
        {full === null && !IN_DEMO ? <span className="photos-fetching">Fetching it from Photos…</span> : null}
      </div>
      {full && "error" in full ? <p className="photos-wait">Full size did not come: {full.error}</p> : null}
      {IN_DEMO ? <p className="photos-wait">The demo shows each photograph at its small size.</p> : null}
      <div className="photos-when">{whenText(index, slot, true)}</div>
      <dl>
        <dt>Where</dt>
        <dd>{place || "—"}{lat !== null && lon !== null ? <small>{lat.toFixed(5)}, {lon.toFixed(5)}</small> : null}</dd>
        <dt>What</dt>
        <dd>{KINDS[index.kind[slot]!] === "video" ? "Video (its first frame)" : kindText(index, slot)}<small>{count(index.width[slot]!)} × {count(index.height[slot]!)}</small></dd>
        <dt>From</dt>
        <dd>{camera >= 0 ? index.cameras[camera] : from >= 0 ? "" : "—"}{from >= 0 ? <small>Saved by {index.sources[from]}</small> : null}</dd>
        <dt>Privacy</dt>
        <dd>
          <span className="photos-tier">SENSITIVE</span>
          <small>
            {index.hidden[slot]
              ? "In your Hidden album: shown on your own pages, with agents kept off by their rules and the read trail."
              : "An outside agent sees it only once you approve this very photo. Models on your own machines may look at it."}
            {" "}Fetched live for this look, and kept nowhere.
          </small>
        </dd>
      </dl>
    </>
  );
}
