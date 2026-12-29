// The Inspirations page's Map tab: every item of a set on an endless canvas (mapScene.ts), placed by
// what its words mean (his caption first, the AI's description, the post's words, the tags; server/mapText.ts) and
// coloured by its cluster, each cluster named by the AI from its nearest members; zoomed out the items are dots, in
// closer tiles of their pictures, and close up each its own thumbnail. A feeling search ranks the items nearest a few
// words ("rainy Sunday calm"), lights them up and flies the view to them, its hits listed beside the map; the clusters are chips
// under the feeling words, and choosing one lights it and flies to it, its blurb the line under the chips. In the
// public demo only (IN_DEMO; the archive's own page shows his items alone, with no switch), two sets, never mixed: his items, and a made-up set of 150 with captions in his manner (marked made up everywhere), which
// shows what full captions would do.
//
// An item opens beside the map (from the bottom on a phone): its picture (a made-up item's two colours), his words,
// the AI's description, the post's own words, its tags and its cluster; one of his opens on to its item. A switch over
// the map picks its view: Map, as it always was, or Patches, each cluster packed apart with its name inside it
// (mapScene.ts's MapView). The set, the view and the search are in the address (?set=made-up&view=patches&feel=...),
// the view Map unless it says Patches. On a phone it is for looking: the map pans and pinches, the
// search and an item read the same, and Make again is left to the desktop.
//
// The keyboard: the view (and the demo's set) is one of two; the feeling words and the clusters are each one Tab stop
// of toggles, the arrows along them; the hits are one Tab stop, the arrows down them, the open one's the stop. An item
// opens in the seam's sheet, which takes the focus and gives it back as it closes; Escape closes it from the page
// beside it too, unless a field, a control or a layer has the key (pageKey). The canvas is an application of its own
// keys (+ − 0 and the arrows), named a map.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from "react";
import { Button, dateText, IN_DEMO, pageKey, Segmented, Sheet, Stop, Stops, Strip, timeText, Toolbar, ToolbarButton, useColours, useRefocus, useSheetSide, useValues } from "life-archive/sdk/viewer.ts";
import { type MapAnswer, type MapCluster, type MapHit, type MapItem, type MapPicture, type MapSearchAnswer, type MapSet, thumbUrl } from "../mapWire.ts";
import { fileUrl } from "./api.ts";
import { askMapAgain, fetchMap, fetchMapItem, searchMap } from "./mapApi.ts";
import { clusterColour, MAP_COLOURS, MAP_FACES, themeOf } from "./mapDraw.ts";
import { MapScene, type MapView, type SceneLight } from "./mapScene.ts";
import "./inspirations.tokens.css";
import "./map.css";

/** How many of a search's best hits the view flies to. */
const FLY_TO_HITS = 8;

/** Words to try, one tap each. */
const SUGGESTIONS = ["rainy Sunday calm", "electric late-night", "golden hour, slow and warm", "playful with the kids", "quiet focus, minimal", "summer road trip freedom"];

/** How the map is drawn, each with what it shows. */
const VIEWS = [
  { key: "map", label: "Map", title: "Every item near its place, the names on pills" },
  { key: "patches", label: "Patches", title: "Each cluster packed apart, its name inside it" },
];

/** The demo's two sets. */
const SETS = [
  { key: "real", label: "Your items" },
  { key: "made-up", label: "Made-up set" },
];

/** The set, the view and the search the address asks for. */
function fromAddress(): { set: MapSet; view: MapView; feel: string } {
  const params = new URLSearchParams(location.search);
  return {
    set: IN_DEMO && params.get("set") === "made-up" ? "made-up" : "real",
    view: params.get("view") === "patches" ? "patches" : "map",
    feel: params.get("feel") ?? "",
  };
}

/** The address with the set, the view and the search in it (the rest of the query kept). */
function toAddress(set: MapSet, view: MapView, feel: string): void {
  const params = new URLSearchParams(location.search);
  params.delete("item");
  if (set === "made-up") params.set("set", set);
  else params.delete("set");
  if (view === "patches") params.set("view", view);
  else params.delete("view");
  if (feel.trim()) params.set("feel", feel.trim());
  else params.delete("feel");
  const query = params.toString();
  history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}`);
}

export function InspirationsMap({ onOpen }: { onOpen: (id: number) => void }) {
  const first = useMemo(fromAddress, []);
  const [set, setSet] = useState<MapSet>(first.set);
  const [view, setView] = useState<MapView>(first.view);
  const [answer, setAnswer] = useState<MapAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [typed, setTyped] = useState(first.feel);
  const [feel, setFeel] = useState(first.feel);
  const [found, setFound] = useState<MapSearchAnswer | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [cluster, setCluster] = useState<number | null>(null);
  /** The cluster the pointer is on, on the map: its chip is outlined (the pointer link). */
  const [pointed, setPointed] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRefocus();
  const dismiss = useRef<HTMLButtonElement>(null);
  /** The view chosen: where the focus goes when what had it is gone and nothing nearer stays. */
  const chosenView = () => root.current?.querySelector<HTMLElement>('[data-part="imap-sets"] [data-checked]') ?? null;

  useEffect(() => toAddress(set, view, feel), [set, view, feel]);

  useEffect(() => {
    const abort = new AbortController();
    setError(null);
    fetchMap(set, abort.signal)
      .then(setAnswer)
      .catch((e: Error) => abort.signal.aborted || setError(e.message));
    return () => abort.abort();
  }, [set, version]);

  // While the map is being made (or its items described and embedded), it is asked again every 20 s.
  const working = answer !== null && (!answer.status.map || answer.status.map.stale || answer.status.embedded < answer.status.items);
  useEffect(() => {
    if (!working) return;
    const later = setInterval(() => document.hidden || setVersion((v) => v + 1), 20_000);
    return () => clearInterval(later);
  }, [working]);

  useEffect(() => {
    if (!feel.trim()) return void setFound(null);
    const abort = new AbortController();
    setSearching(true);
    setSearchError(null);
    searchMap(set, feel, abort.signal)
      .then((result) => setFound(result))
      .catch((e: Error) => abort.signal.aborted || setSearchError(e.message))
      .finally(() => abort.signal.aborted || setSearching(false));
    return () => abort.abort();
  }, [set, feel]);

  const switchSet = (next: MapSet) => {
    if (next === set) return;
    setAnswer(null);
    setFound(null);
    setCluster(null);
    setOpen(null);
    setSet(next);
  };
  const search = (event?: FormEvent, words = typed) => {
    event?.preventDefault();
    setTyped(words);
    setFeel(words);
    setCluster(null);
  };
  const again = async (from: HTMLElement) => {
    // Make again is gone while the map is made again: the focus to the notice saying so.
    refocus.after(() => dismiss.current ?? chosenView(), from);
    try {
      await askMapAgain(set);
      setNotice("Asked: the server makes the map again within a minute or two.");
      setVersion((v) => v + 1);
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  const clusters = answer?.clusters ?? [];
  const rank = useMemo(() => new Map((found?.hits ?? []).map((hit, i) => [hit.item, i])), [found]);
  const light = useMemo<SceneLight>(() => ({ hits: rank.size > 0 ? rank : null, cluster, open }), [rank, cluster, open]);
  const thumbs = useMemo(() => new Map((answer?.points ?? []).map((p) => [p.item, p.thumb])), [answer]);

  // A search's results, once both they and the map are here, are flown to: once for each search.
  const scene = useRef<MapScene | null>(null);
  const flownFor = useRef<MapSearchAnswer | null>(null);
  const placed = answer !== null && answer.points.length > 0;
  useEffect(() => {
    if (!found || !placed || flownFor.current === found || !scene.current) return;
    flownFor.current = found;
    if (found.hits.length > 0) scene.current.flyToItems(found.hits.slice(0, FLY_TO_HITS).map((hit) => hit.item));
  }, [found, placed]);
  // A cluster and a search are two ways of lighting the map, one at a time: choosing a cluster ends the search.
  const searched = feel.trim() !== "";
  const chooseCluster = (n: number) => {
    if (searched) search(undefined, "");
    setCluster(n === cluster ? null : n);
    if (n !== cluster) scene.current?.flyToCluster(n);
  };
  const openHit = (item: number) => {
    setOpen(item);
    scene.current?.flyToItems([item], 170);
  };

  return (
    <div className="imap" ref={root}>
      <div className="imap__bar">
        <Segmented part="imap-sets" touch="rare" label="How the map is drawn" segments={VIEWS} chosen={view} onChoose={(key) => setView(key as MapView)} />
        {IN_DEMO && <Segmented part="imap-sets" touch="rare" label="Which items" segments={SETS} chosen={set} onChoose={(key) => switchSet(key as MapSet)} />}
        {IN_DEMO && set === "made-up" && <span className="imap__madeup">Made up: 150 invented inspirations, not yours</span>}
      </div>
      {answer && <Status answer={answer} onAgain={again} />}
      {notice && (
        // Only the words are said as they come; the ✕ hands the focus to the view chosen.
        <p className="insp__notice">
          <span role="status">{notice}</span>{" "}
          <Button
            ref={dismiss}
            className="insp__dismiss"
            label="Dismiss"
            onPress={(event) => {
              refocus.after(chosenView, event.currentTarget);
              setNotice(null);
            }}
          >
            ✕
          </Button>
        </p>
      )}
      {error && <p className="insp__meta">{error}</p>}

      <form className="imap__search" onSubmit={search} role="search">
        <input
          type="search"
          value={typed}
          placeholder="A feeling, a weather, a scene: rainy Sunday calm"
          aria-label="Feeling search"
          enterKeyHint="search"
          onChange={(event) => {
            setTyped(event.target.value);
            if (!event.target.value) search(undefined, "");
          }}
        />
        <Button type="submit" className="insp__button">Find</Button>
      </form>
      <div className="imap__chips">
        <span className="imap__chips-label">Feel</span>
        <Strip part="imap-strip">
          <Toolbar part="imap-row" label="Feel">
            {SUGGESTIONS.map((words) => (
              <ToolbarButton key={words} part="imap-feel" touch="rare" className="insp__tag" pressed={feel === words} onPress={() => search(undefined, words)}>{words}</ToolbarButton>
            ))}
          </Toolbar>
        </Strip>
        <Clusters clusters={clusters} chosen={cluster} pointed={pointed} onChoose={chooseCluster} onPoint={(n) => scene.current?.setChipPreview(n)} />
      </div>

      <div className={`imap__body${searched ? " imap__body--side" : ""}`}>
        <div className="imap__canvas card">
          {placed ? (
            <Canvas answer={answer} set={set} view={view} light={light} scene={scene} onTap={setOpen} onStale={() => setVersion((v) => v + 1)} onPoint={setPointed} />
          ) : (
            <p className="imap__empty">{!answer ? "Loading the map…" : emptyWhy(answer)}</p>
          )}
        </div>
        {searched && (
          <div className="imap__side">
            <Results set={set} feel={feel} found={found} searching={searching} error={searchError} clusters={clusters} thumbs={thumbs} open={open} onOpen={openHit} />
          </div>
        )}
      </div>
      {/* The seam's sheet, in the browser's top layer: the view's rise animation's transform on its parents holds it no more. */}
      {open !== null && <ItemCard set={set} item={open} rank={rank.get(open)} onClose={() => setOpen(null)} onOpen={onOpen} />}
    </div>
  );
}

/** Why there is no map to draw yet. */
function emptyWhy(answer: MapAnswer): string {
  const { status } = answer;
  if (status.items === 0) return "Nothing kept yet, so nothing to map.";
  if (status.embedder.unavailable) return `No map yet: ${status.embedder.unavailable}.`;
  return `No map yet: ${status.embedded} of ${status.items} items embedded; the server makes the map once they all are.`;
}

/** Where the work stands, in one line, and Make again. */
function Status({ answer, onAgain }: { answer: MapAnswer; onAgain: (from: HTMLElement) => void }) {
  const { status } = answer;
  const d = status.described;
  const model = status.embedder.model.replace(/^onnx-community\//, "").replace(/-ONNX/, "");
  return (
    <p className="imap__status">
      <span>{status.items.toLocaleString()} items</span>
      {d && <span>{d.done.toLocaleString()} described by the AI{d.waiting > 0 ? `, ${d.waiting.toLocaleString()} waiting` : ""}{d.failed > 0 ? `, ${d.failed} given up on` : ""}</span>}
      <span title={status.embedder.model}>{status.embedded.toLocaleString()} embedded on this Mac ({model})</span>
      {status.embedder.unavailable && <span className="imap__warn">{status.embedder.unavailable}</span>}
      {status.map && (
        <span>
          {status.map.k} clusters, made {dateText(status.map.madeAt)} {timeText(status.map.madeAt)}, named by {status.map.namedBy}
          {status.map.stale ? " · being made again" : ""}
        </span>
      )}
      {status.map && !status.map.stale && (
        <Button className="insp__button imap__again" onPress={(event) => onAgain(event.currentTarget)}>Make again</Button>
      )}
    </p>
  );
}

/** The map's canvas (mapScene.ts), with its zoom buttons: given the map, what is lit, and where the scene is kept for the page to fly it. */
function Canvas({ answer, set, view, light, scene, onTap, onStale, onPoint }: {
  answer: MapAnswer;
  set: MapSet;
  view: MapView;
  light: SceneLight;
  scene: RefObject<MapScene | null>;
  onTap: (item: number | null) => void;
  onStale: () => void;
  onPoint: (cluster: number | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // The scene lives as long as the canvas; what it calls back reaches the page's latest handlers.
  const handlers = useRef({ onTap, onStale, onPoint });
  handlers.current = { onTap, onStale, onPoint };
  useEffect(() => {
    const made = new MapScene(canvas.current!, {
      tap: (item) => handlers.current.onTap(item),
      stale: () => handlers.current.onStale(),
      preview: (cluster) => handlers.current.onPoint(cluster),
    });
    scene.current = made;
    return () => {
      made.destroy();
      scene.current = null;
    };
  }, [scene]);
  // The skin's colours and faces where the canvas sits, read again when the look or the skin changes (a new theme
  // only then): the scene draws again at once, no pointer needed.
  const colours = useColours(canvas, MAP_COLOURS);
  const faces = useValues(canvas, MAP_FACES);
  const theme = useMemo(() => colours && faces && themeOf(colours, faces), [colours, faces]);
  useEffect(() => void (theme && scene.current?.setTheme(theme)), [scene, theme]);
  // The view before the data, so the first layout is already the view's.
  useEffect(() => scene.current?.setView(view), [scene, view]);
  useEffect(() => scene.current?.setData({ set, points: answer.points, clusters: answer.clusters, atlas: answer.atlas }), [scene, set, answer]);
  useEffect(() => scene.current?.setLight(light), [scene, light]);
  return (
    <div className="imap__stage">
      <canvas
        ref={canvas}
        className="imap__plane"
        tabIndex={0}
        // Operated, not looked at: its own keys (mapScene.ts), said as shortcuts, and no picture.
        role="application"
        aria-roledescription="map"
        aria-keyshortcuts="+ - 0 ArrowUp ArrowDown ArrowLeft ArrowRight"
        aria-label={`A map of ${answer.points.length} inspirations in ${answer.clusters.length} clusters: drag to move, pinch or scroll to zoom, tap an item to open it`}
      />
      <div className="imap__zoom" role="group" aria-label="Zoom">
        <Button touch="rare" label="Zoom in" title="Zoom in (+)" onPress={() => scene.current?.zoomBy(1.8)}>+</Button>
        <Button touch="rare" label="Zoom out" title="Zoom out (−)" onPress={() => scene.current?.zoomBy(1 / 1.8)}>−</Button>
        <Button touch="rare" label="The whole map" title="The whole map (0)" onPress={() => scene.current?.fit()}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Button>
      </div>
    </div>
  );
}

/**
 * The clusters as chips under the feeling words, biggest first, each its colour, name and size; choosing one lights it
 * on the map and flies there, choosing it again puts it out. The chosen cluster's blurb is the line under them (a hint
 * while none is chosen, so the map below never jumps). The pointer link: a mouse on a chip makes its cluster glow on
 * the map, and the chip of the cluster the mouse is on, on the map, is outlined.
 */
function Clusters({ clusters, chosen, pointed, onChoose, onPoint }: {
  clusters: MapCluster[];
  chosen: number | null;
  pointed: number | null;
  onChoose: (n: number) => void;
  onPoint: (n: number | null) => void;
}) {
  if (clusters.length === 0) return null;
  const lit = clusters.find((c) => c.n === chosen);
  return (
    <>
      <span className="imap__chips-label">Clusters</span>
      <Strip part="imap-strip">
        <Toolbar part="imap-row" label="Clusters">
          {clusters.map((c) => (
            // Kept by its cluster's number, so a chip is the same button from one drawing to the next (the pointer link).
            <ToolbarButton
              key={c.n}
              part="imap-cluster"
              touch="rare"
              className="imap__cluster"
              data-preview={pointed === c.n || undefined}
              style={{ "--dot": clusterColour(c.n) } as CSSProperties}
              pressed={chosen === c.n}
              title={c.blurb || undefined}
              onPress={() => onChoose(c.n)}
              onPointerEnter={(event) => event.pointerType === "mouse" && onPoint(c.n)}
              onPointerLeave={(event) => event.pointerType === "mouse" && onPoint(null)}
            >
              <span className="imap__dot" />
              {c.name}
              <span className="imap__count">{c.size}</span>
            </ToolbarButton>
          ))}
        </Toolbar>
      </Strip>
      <p className={`imap__blurb${lit ? "" : " imap__blurb--hint"}`} aria-live="polite">
        {lit ? <><strong>{lit.name}</strong> {lit.blurb}</> : "Choose a cluster to light it and fly to it; choose it again to put it out."}
      </p>
    </>
  );
}

/** A feeling search's hits, best first, and the clusters they sit in. */
function Results({ set, feel, found, searching, error, clusters, thumbs, open, onOpen }: {
  set: MapSet;
  feel: string;
  /** Each item's picture version on the map (null for none): a hit with one shows its small thumbnail. */
  thumbs: Map<number, string | null>;
  found: MapSearchAnswer | null;
  searching: boolean;
  error: string | null;
  clusters: MapCluster[];
  open: number | null;
  onOpen: (item: number) => void;
}) {
  if (error) return <p className="insp__meta">{error}</p>;
  if (!found) return <p className="insp__meta">{searching ? `Looking for “${feel}”…` : ""}</p>;
  const names = new Map(clusters.map((c) => [c.n, c.name]));
  const near = found.clusters.filter((c) => c.hits > 0).slice(0, 4);
  return (
    <div className="imap__results card">
      <p className="imap__results-head">
        Nearest <strong>“{found.q}”</strong>
        {near.length > 0 && <> · mostly in {near.map((c, i) => (
          <span key={c.n}>{i > 0 ? ", " : ""}<span className="imap__dot" style={{ background: clusterColour(c.n) }} /> {c.name} ({c.hits})</span>
        ))}</>}
      </p>
      {/* One Tab stop, the arrows down the hits; the open one is the stop, and marked the current one. */}
      <Stops as="ol" aria-label="Hits" arrows="column" current={open === null ? undefined : String(open)}>
        {found.hits.map((hit, i) => (
          <li key={hit.item}>
            <Stop stop={String(hit.item)} aria-current={open === hit.item || undefined} onClick={() => onOpen(hit.item)}>
              <span className="imap__hit-rank">{i + 1}</span>
              <Thumb picture={thumbs.get(hit.item) && set === "real" ? { url: thumbUrl(set, hit.item, thumbs.get(hit.item)!, "tile") } : hit.picture} />
              <span className="imap__hit-body">
                <span className="imap__hit-name">{hit.name}</span>
                <span className="imap__hit-meta">
                  <span className="imap__dot" style={{ background: clusterColour(hit.cluster) }} /> {hit.cluster === null ? "not on the map yet" : names.get(hit.cluster)}
                </span>
                {hit.caption && <span className="imap__hit-caption">{hit.caption.split("\n")[0]}</span>}
              </span>
              <Score hit={hit} best={found.hits[0]!.score} />
            </Stop>
          </li>
        ))}
      </Stops>
    </div>
  );
}

/** How near a hit is, as a bar against the best hit's, and its cosine. */
function Score({ hit, best }: { hit: MapHit; best: number }) {
  const share = best > 0 ? Math.max(0.05, hit.score / best) : 0;
  return (
    <span className="imap__score" title={`cosine ${hit.score.toFixed(3)}`}>
      <span style={{ width: `${Math.round(share * 100)}%` }} />
      <em>{hit.score.toFixed(2)}</em>
    </span>
  );
}

function Thumb({ picture, large = false }: { picture: MapPicture; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  const className = large ? "imap__picture" : "imap__thumb";
  if (picture && "colours" in picture) return <span className={`${className} imap__swatch`} style={{ background: `linear-gradient(135deg, ${picture.colours[0]}, ${picture.colours[1]})` }} />;
  const src = picture && !broken ? ("fileId" in picture ? fileUrl(picture.fileId) : picture.url) : null;
  if (!src) return large ? null : <span className={`${className} imap__swatch`} />;
  return <img className={className} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

/**
 * One item, opened from the map: beside it on a desktop, from the bottom on a phone, in the seam's sheet (named "The
 * item", its heading unseen: the item's name heads it). It takes the focus as it opens and gives it back (to the hit or
 * the map that opened it) as it closes; Escape closes it from inside it, and from the page beside it when the key is
 * the page's (pageKey: not a field's, a control's or another layer's).
 */
function ItemCard({ set, item, rank, onClose, onOpen }: { set: MapSet; item: number; rank: number | undefined; onClose: () => void; onOpen: (id: number) => void }) {
  const side = useSheetSide();
  const [detail, setDetail] = useState<MapItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setDetail(null);
    fetchMapItem(set, item, abort.signal)
      .then(setDetail)
      .catch((e: Error) => abort.signal.aborted || setError(e.message));
    return () => abort.abort();
  }, [set, item]);
  // Heard as the key goes down the page (capture), before the sheet's library marks it used: while a sheet is open it
  // marks every Escape so, the focus in it or not, which would leave no Escape the page's. pageKey still gives the key
  // to a field, a list and any layer (the sheet itself, which closes on its own).
  useEffect(() => {
    const close = (event: KeyboardEvent) => pageKey(event) === "Escape" && onClose();
    addEventListener("keydown", close, true);
    return () => removeEventListener("keydown", close, true);
  }, [onClose]);
  return (
    <Sheet open title="The item" part="imap-card" side={side} onClose={onClose}>
      {error && <p className="insp__meta">{error}</p>}
      {!detail ? <p className="insp__meta">Loading…</p> : (
        <>
          <Thumb picture={detail.picture} large />
          {set === "made-up" && <p className="imap__madeup">Made up</p>}
          <h3 className="imap__card-name">{rank !== undefined && <span className="imap__hit-rank">{rank + 1}</span>}{detail.name}</h3>
          <p className="imap__card-meta">{detail.platform} {detail.form}{detail.author ? ` · ${detail.author}` : ""}</p>
          {detail.cluster && (
            <p className="imap__card-cluster"><span className="imap__dot" style={{ background: clusterColour(detail.cluster.n) }} /> {detail.cluster.name}</p>
          )}
          <h4>{set === "made-up" ? "The caption (made up)" : "Your words"}</h4>
          <p className={detail.caption ? "imap__words" : "imap__none"}>{detail.caption || "None yet: a caption counts for most on the map."}</p>
          <h4>{set === "made-up" ? "What it shows (made up)" : "What it shows, by the AI"}</h4>
          <p className={detail.description ? "imap__words" : "imap__none"}>{detail.description?.text ?? "Not described yet."}</p>
          {detail.postText && (
            <details>
              <summary>Its own words</summary>
              <p className="imap__words">{detail.postText}</p>
            </details>
          )}
          {(detail.tags.length > 0 || detail.aiTags.length > 0) && (
            <p className="insp__chips">
              {detail.tags.map((tag) => <span key={`m${tag}`} className="insp__tag">{tag}</span>)}
              {detail.aiTags.map((tag) => <span key={`a${tag}`} className="insp__tag insp__tag--ai">{tag}</span>)}
            </p>
          )}
          <p className="imap__card-actions">
            {set === "real" && <Button className="imap__action" onPress={() => { onClose(); onOpen(detail.item); }}>Open the item</Button>}
            {detail.link && <a href={detail.link} target="_blank" rel="noreferrer noopener">Open the post ↗</a>}
          </p>
        </>
      )}
    </Sheet>
  );
}
