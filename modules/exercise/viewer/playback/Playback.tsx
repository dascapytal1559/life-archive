// An activity's playback (the captain's ask: "Strava has this really cool feature that lets you play back your
// journey … wonder if we can do better"): the route replayed in 3D, a camera following a marker along it with the
// trail behind, over the archive's own 3D (localScene.ts, always, and what it opens on) or, when the owner chooses it,
// the photorealistic city (photorealScene.ts, when the archive has its credentials; scene.ts's sceneKinds): play and pause, 1x to 8x of the time it took or a fast flyover of the
// whole route, a scrubber, and the moment's readouts (time, distance, speed, heart rate and its zone, elevation).
// Opened from an activity's page (its address with &play=1); full screen, and on a phone too (it only reads).
//
// It is the seam's dialog (Dialog, through sdk/viewer.ts), over the whole window: the page beneath out of reach while
// it is open, the focus kept inside it (on Play once the route has loaded, so Space plays at once), and back on the
// page's Play back in 3D as it closes. What the route is shown over and the speed are each one of a few (Segmented):
// one Tab stop, the arrows choosing; a kind that failed to load is shown and cannot be chosen.
//
// Keys, wherever the focus is in it (pageKey: a control's own keys and a layer opened over it are theirs): Space plays
// and pauses (but a focused button's Space presses that button), ← and → step ten seconds of the recording at 1x (more
// at a faster speed), Escape closes (the dialog's own, topmost layer first). The scrubber is the platform's slider,
// named, its value said as the time on the recording's clock ("12:04 of 41:30"); its arrows step as the page's ←→ do,
// Page Up and Page Down a minute of that, Home and End to the ends.
//
// The scenes' colours are the skin's, read where the player sits (scene.ts's ScenePalette); a change of look or skin
// while it is open (the device turning to night under Automatic) reaches every scene made, in place.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Button, Dialog, Icon, pageKey, Segmented, useColours, useMapPalette, useNumbers, useRefocus } from "life-archive/sdk/viewer.ts";
import { playbackUrl, type PlaybackTrack } from "../../wire.ts";
import { clockText, distanceText, speedWay } from "../format.ts";
import { followCamera, type Shot } from "./camera.ts";
import { localScene } from "./localScene.ts";
import { photorealScene } from "./photorealScene.ts";
import { SCENE_COLOURS, SCENE_NUMBERS, sceneKinds, type PlaybackScene, type SceneKind, type ScenePalette } from "./scene.ts";
import { groundUnder, type GroundAt } from "./terrainSampler.ts";
import { timelineOf, type Frame, type Timeline } from "./timeline.ts";
import "./playback.tokens.css";
import "./playback.css";

/** The speeds offered: times the time it took, and the flyover, the whole route in FLYOVER_S. */
export const SPEEDS = [1, 2, 4, 8, "flyover"] as const;
export type Speed = (typeof SPEEDS)[number];
export const FLYOVER_S = 45;

/** How many times faster than the recording a speed plays, for a playback of `duration` seconds. */
export const rateOf = (speed: Speed, duration: number): number => (speed === "flyover" ? Math.max(1, duration / FLYOVER_S) : speed);

/** The readouts are re-drawn this often (the scene itself every frame). */
const READOUT_MS = 100;

/** A step of the page's ← and →, and of the scrubber's arrows: seconds of the recording at 1x (times the speed's rate). */
export const STEP_S = 10;
/** The scrubber's Page Up and Page Down: this many steps (a minute at 1x). */
export const PAGE_STEPS = 6;
/** The scrubber's keys it steps by, and how many steps each; the rest (Home, End) are the slider's own. */
const SCRUB_STEPS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: PAGE_STEPS, PageDown: -PAGE_STEPS };
/** A control whose own Space presses it: Space there is not the playback's. */
const PRESSED_BY_SPACE = "button, a[href], summary, [role=button], [role=radio], [role=checkbox], [role=switch]";

/** How long a note stays up. */
const NOTE_MS = 10_000;

const KIND_NAMES: Record<SceneKind, string> = { photoreal: "Photoreal city", local: "This Mac's 3D" };

export function Playback({ id, onClose }: { id: string; onClose: () => void }) {
  const [track, setTrack] = useState<PlaybackTrack | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    fetch(playbackUrl(id), { signal: abort.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as PlaybackTrack & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
        setTrack(body);
      })
      .catch((error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, [id]);

  // In the browser's top layer, over the whole window (playback.css undoes the seam's column for the part `pb`); still
  // inside the page's elements, so the console's tokens reach it. Escape is the dialog's.
  return (
    <Dialog open label="Playback of the route" onClose={onClose} part="pb">
      {track ? <Player track={track} onClose={onClose} /> : (
        <div className="pb__wait">
          <p>{failed ? `The playback is unavailable: ${failed}` : "Loading the route…"}</p>
          <Button className="pb__button" onPress={onClose}>Close</Button>
        </div>
      )}
    </Dialog>
  );
}

function Player({ track, onClose }: { track: PlaybackTrack; onClose: () => void }) {
  const timeline = useMemo<Timeline>(() => timelineOf(track), [track]);
  const boxes = { local: useRef<HTMLDivElement>(null), photoreal: useRef<HTMLDivElement>(null) };
  const root = useRef<HTMLDivElement>(null);
  const basemap = useMapPalette(root);
  const sceneColours = useColours(root, SCENE_COLOURS);
  const sceneNumbers = useNumbers(root, SCENE_NUMBERS);
  const palette = useMemo<ScenePalette | null>(
    () => (basemap && sceneColours && sceneNumbers ? { map: basemap, colours: sceneColours, numbers: sceneNumbers } : null),
    [basemap, sceneColours, sceneNumbers],
  );
  const scrubber = useRef<HTMLInputElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const refocus = useRefocus();
  const [kind, setKind] = useState<SceneKind>(() => sceneKinds(track)[0]!);
  const [ready, setReady] = useState<Partial<Record<SceneKind, boolean>>>({});
  const [note, setNote] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [frame, setFrame] = useState<Frame>(() => timeline.frameAt(0));

  // What the frame loop reads: kept out of React's state, so a frame never waits for a render.
  const engine = useRef({
    at: 0,
    playing: false,
    speed: 1 as Speed,
    jumped: true,
    kind,
    scenes: {} as Partial<Record<SceneKind, PlaybackScene>>,
    making: {} as Partial<Record<SceneKind, Promise<PlaybackScene>>>,
    /** The palette of the moment, and the one each scene made draws in. */
    palette: null as ScenePalette | null,
    painted: {} as Partial<Record<SceneKind, ScenePalette>>,
    closing: undefined as ReturnType<typeof setTimeout> | undefined,
    closed: false,
    ground: null as GroundAt | null,
    camera: followCamera({ target: [timeline.frameAt(0).lng, timeline.frameAt(0).lat], heading: timeline.frameAt(0).heading }),
  });
  engine.current.playing = playing;
  engine.current.speed = speed;
  engine.current.kind = kind;
  engine.current.palette = palette;
  engine.current.camera.shot = (speed === "flyover" ? "flyover" : "follow") satisfies Shot;

  // The terrain under the route, read once, for the photorealistic city's heights and the elevation readout.
  const groundReady = useMemo(() => groundUnder(track, timeline.bounds).then((ground) => (engine.current.ground = ground)), [track, timeline]);

  // Each scene made once, the first time it is shown, and kept while the playback is open: the city's tileset is asked
  // for once a playback (one session). What is being made is kept on the engine, which outlives React's StrictMode
  // putting the player up twice, so that never makes a second (nor asks for a second session). A scene is made in the
  // palette of the moment, once it has been read.
  const paletteRead = palette !== null;
  useEffect(() => {
    const live = engine.current;
    const made = live.palette;
    if (live.making[kind] || !made) return;
    const box = boxes[kind].current;
    if (!box) return;
    const making =
      kind === "local"
        ? localScene(box, track, timeline, made)
        : groundReady.then((ground) => photorealScene(box, track, timeline, track.photoreal!, ground, made));
    live.making[kind] = making;
    making
      .then((scene) => {
        if (live.closed) return scene.destroy();
        live.scenes[kind] = scene;
        live.painted[kind] = made;
        // The look or the skin changed while it was being made.
        if (live.palette && live.palette !== made) {
          scene.setPalette(live.palette);
          live.painted[kind] = live.palette;
        }
        live.jumped = true;
        setReady((was) => ({ ...was, [kind]: true }));
      })
      .catch((error: Error) => {
        if (live.closed) return;
        // The city failed while chosen, and its segment is disabled now: the focus on the kinds goes to the kind shown
        // in its place, not to nothing with the disabled segment.
        const kinds = root.current?.querySelector('[data-part="pb-kinds"]');
        if (kind === "photoreal" && kinds?.contains(document.activeElement)) {
          refocus.after(() => kinds.querySelector<HTMLElement>('[data-part="segment"][data-checked]'), document.activeElement);
        }
        setReady((was) => ({ ...was, [kind]: false }));
        setNote(kind === "photoreal" ? `The photoreal city is unavailable (${error.message}); showing this Mac's 3D.` : `The 3D map could not be drawn: ${error.message}`);
        if (kind === "photoreal") setKind("local");
      });
  }, [kind, paletteRead]);

  // A change of look or skin while it is open: every scene made takes the new palette, keeping its place.
  useEffect(() => {
    const live = engine.current;
    if (!palette) return;
    for (const [shown, scene] of Object.entries(live.scenes) as [SceneKind, PlaybackScene | undefined][]) {
      if (!scene || live.painted[shown] === palette) continue;
      scene.setPalette(palette);
      live.painted[shown] = palette;
    }
  }, [palette]);

  // A note (the city unavailable) is said for a while, then gets out of the way.
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  // Every scene goes with the playback: a moment after the player is taken down, unless it is put straight back up.
  useEffect(() => {
    const live = engine.current;
    clearTimeout(live.closing);
    return () => {
      live.closing = setTimeout(() => {
        live.closed = true;
        Object.values(live.scenes).forEach((scene) => scene?.destroy());
        live.scenes = {};
      });
    };
  }, []);

  // A change of size reaches every scene.
  useEffect(() => {
    const sized = new ResizeObserver(() => Object.values(engine.current.scenes).forEach((scene) => scene?.resize()));
    if (root.current) sized.observe(root.current);
    return () => sized.disconnect();
  }, []);

  // The scrubber at a moment: its value, and the time said for it on the recording's clock, as the Time readout says it
  // (written straight to the slider, as its value is, so a frame never waits for a render).
  const total = useMemo(() => clockText(timeline.frameAt(timeline.duration).elapsed), [timeline]);
  const place = (shown: Frame) => {
    const slider = scrubber.current;
    if (!slider) return;
    slider.value = String(shown.at);
    const said = `${clockText(shown.elapsed)} of ${total}`;
    if (slider.getAttribute("aria-valuetext") !== said) slider.setAttribute("aria-valuetext", said);
  };

  // The route loaded: the focus, on the loading's Close until now (gone with it) or on the dialog itself, goes to Play,
  // so Space plays at once.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body || active === root.current?.closest("[data-part='pb']")) playButton.current?.focus();
  }, []);

  // The frame loop: the time moved on by the speed, the moment's frame, the camera eased after it, the scene drawn.
  // With &record=1 in the address the clock stands still and window.__playback.step(dt) moves it one frame, so a
  // clip can be captured frame by frame at an exact rate (a screen recording would race the scene).
  useEffect(() => {
    const live = engine.current;
    const recording = new URLSearchParams(location.search).has("record");
    let last = performance.now();
    let readout = 0;
    let request = 0;
    const advance = (dt: number, now: number) => {
      if (live.playing) {
        live.at = Math.min(timeline.duration, live.at + dt * rateOf(live.speed, timeline.duration));
        if (live.at >= timeline.duration) setPlaying(false);
      }
      const shown = timeline.frameAt(live.at);
      // In the flyover the camera looks far ahead, so its turns are the route's big ones.
      const heading = live.speed === "flyover" ? bearingTo(shown, timeline.pointAhead(live.at, 600)) : shown.heading;
      const camera = live.jumped ? live.camera.snap([shown.lng, shown.lat], heading) : live.camera.step(dt, [shown.lng, shown.lat], heading);
      live.jumped = false;
      live.scenes[live.kind]?.show(shown, camera);
      // Not while the slider has the focus: a drag of it, or its keys, set it then.
      if (document.activeElement !== scrubber.current) place(shown);
      if (now - readout > READOUT_MS) {
        readout = now;
        setFrame(shown);
      }
    };
    if (recording) {
      let clock = 0;
      Object.assign(window, { __playback: { step: (dt: number) => advance(dt, (clock += dt * 1000)), seek: (at: number) => seek(at) } });
      advance(0, 0);
      return () => void Object.assign(window, { __playback: undefined });
    }
    const tick = (now: number) => {
      advance(Math.min(0.1, (now - last) / 1000), now);
      last = now;
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [timeline]);

  const seek = (at: number) => {
    engine.current.at = Math.min(timeline.duration, Math.max(0, at));
    engine.current.jumped = true;
  };
  const toggle = () => {
    if (!playing && engine.current.at >= timeline.duration) seek(0);
    setPlaying(!playing);
  };

  /** One step of the arrows, seconds of the playback's time: STEP_S at 1x, more at a faster speed. */
  const step = () => STEP_S * rateOf(engine.current.speed, timeline.duration);

  // The playback's keys (the file's top), heard once for its life: what they do is read from `act`, the latest render's.
  const act = useRef({ toggle, seek, step });
  act.current = { toggle, seek, step };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const onScrubber = target !== null && target === scrubber.current;
      // The slider takes its own keys (pageKey leaves a field's alone), but has no use for Space: there it plays too.
      const plain = !(event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey);
      const key = onScrubber && plain && event.key === " " ? " " : pageKey(event, root.current);
      if (key === " ") {
        // A focused button's own Space presses it (Play plays, the ✕ closes, a speed is chosen).
        if (!onScrubber && target?.closest(PRESSED_BY_SPACE)) return;
        act.current.toggle();
      } else if (key === "ArrowRight" || key === "ArrowLeft") {
        act.current.seek(engine.current.at + (key === "ArrowRight" ? 1 : -1) * act.current.step());
      } else return;
      event.preventDefault();
    };
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  }, []);

  // The slider's arrows and Page keys step through the recording as the page's ←→ do, not a tenth of a second a press.
  const scrubKeys = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const steps = SCRUB_STEPS[event.key];
    if (steps === undefined || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    seek(engine.current.at + steps * step());
    place(timeline.frameAt(engine.current.at));
  };

  const elevation = frame.altitude ?? engine.current.scenes[kind]?.groundAt(frame.lng, frame.lat) ?? engine.current.ground?.(frame.lng, frame.lat) ?? null;
  const way = speedWay(track.family);
  return (
    <div className="pb__player" ref={root}>
      <div className="pb__stage">
        <div ref={boxes.local} className={`pb__scene${kind === "local" ? " pb__scene--shown" : ""}`} />
        {track.photoreal && <div ref={boxes.photoreal} className={`pb__scene pb__scene--photoreal${kind === "photoreal" ? " pb__scene--shown" : ""}`} />}
        {!ready[kind] && <p className="pb__loading">{kind === "photoreal" ? "Loading the photoreal city…" : "Loading the 3D map…"}</p>}
      </div>

      <header className="pb__top">
        <Button className="pb__close" onPress={onClose} label="Close the playback">
          <Icon name="prev" />
        </Button>
        <div className="pb__title">
          <h2>{track.title}</h2>
          <span>{track.start.replace("T", " · ")}</span>
        </div>
        {track.photoreal && (
          <Segmented
            part="pb-kinds"
            touch="rare"
            label="What the route is shown over"
            segments={sceneKinds(track).map((k) => ({ key: k, label: KIND_NAMES[k], disabled: k === "photoreal" && ready.photoreal === false }))}
            chosen={kind}
            onChoose={(k) => setKind(k as SceneKind)}
          />
        )}
      </header>

      <dl className="pb__stats" aria-live="off">
        <Stat label="Time" value={clockText(frame.elapsed)} />
        <Stat label="Distance" value={distanceText(frame.distance)} />
        <Stat label={way === "speed" ? "Speed" : "Pace"} value={speedReadout(way, frame.speed)} />
        {track.heartRate && (
          <Stat
            label="Heart rate"
            value={frame.heartRate === null ? "—" : `${frame.heartRate} bpm`}
            extra={frame.zone !== null ? <span className={`pb__zone zone--${frame.zone}`}>Z{frame.zone}</span> : undefined}
          />
        )}
        {track.heartRateNote && <Stat label="Heart rate" value="—" extra={<span className="pb__why">{track.heartRateNote}.</span>} />}
        <Stat label="Elevation" value={elevation === null ? "—" : `${Math.round(elevation)} m`} />
      </dl>

      {note && <p className="pb__note" role="status">{note}</p>}

      <footer className="pb__controls">
        <Button className="pb__play" ref={playButton} onPress={toggle} label={playing ? "Pause" : "Play"}>
          {playing ? <PauseGlyph /> : <PlayGlyph />}
        </Button>
        <input
          ref={scrubber}
          className="pb__scrub"
          type="range"
          min={0}
          max={timeline.duration}
          step={0.1}
          defaultValue={0}
          aria-label="Where in the activity"
          onInput={(event) => {
            seek(Number(event.currentTarget.value));
            place(timeline.frameAt(engine.current.at));
          }}
          onKeyDown={scrubKeys}
        />
        <Segmented
          part="pb-speeds"
          touch="rare"
          label="Speed"
          segments={SPEEDS.map((s) => ({ key: String(s), label: s === "flyover" ? "Flyover" : `${s}x` }))}
          chosen={String(speed)}
          onChoose={(s) => setSpeed(s === "flyover" ? "flyover" : (Number(s) as Speed))}
        />
      </footer>
    </div>
  );
}

function Stat({ label, value, extra }: { label: string; value: string; extra?: ReactNode }) {
  return (
    <div className="pb__stat">
      <dt>{label}</dt>
      <dd>
        {value}
        {extra}
      </dd>
    </div>
  );
}

/** The moment's speed as the sport writes it: km/h on a bike, minutes a kilometre on foot, a 100 m in the water. */
export function speedReadout(way: ReturnType<typeof speedWay>, metresPerSecond: number): string {
  if (way === "speed") return `${(metresPerSecond * 3.6).toFixed(1)} km/h`;
  if (metresPerSecond < 0.3) return "—";
  return way === "pace-100m" ? `${clockText(100 / metresPerSecond)} /100m` : `${clockText(1000 / metresPerSecond)} /km`;
}

/** The bearing from the frame's point to `to`, degrees clockwise from north. */
function bearingTo(from: Frame, to: [number, number]): number {
  const dx = (to[0] - from.lng) * Math.cos((from.lat * Math.PI) / 180);
  const dy = to[1] - from.lat;
  return dx === 0 && dy === 0 ? from.heading : ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

const PlayGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
);
const PauseGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
);
