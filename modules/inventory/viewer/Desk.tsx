// One setup on the Inventory page's Setups tab (SetupsView.tsx): its heading, its desk seen from his chair (desk.ts),
// the cables lying on it under the things when its links are shown (deskCables.ts), and on a phone the list of its
// things under it (SetupList.tsx). Each thing is the Things tab's card, its picture or its ring of dots, with its short
// name under it on a desk-sized screen; a press on one lights it, its own cable and its row in the list, and with its
// links shown tells a screen reader what it plugs into. On a desk-sized screen, outside the static demo, Arrange lets
// him drag each thing to where it stands and its corner to its width, or move the focused one with the keys
// (arrange.ts); the whole desk is drawn while he does, and stays where it was drawn, and when he is done the surface is
// drawn afresh, just big enough for its things.

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button, countText, IN_DEMO, useNarrow } from "life-archive/sdk/viewer.ts";
import { itemName, SETUP_SIZE, type InventoryItem, type ItemsAnswer, type Place } from "../wire.ts";
import { keyMove, onDesk, useArrange, withPlace } from "./arrange.ts";
import { cablesOf, type Cable } from "./deskCables.ts";
import { fitOf, fitted, fittedLook, groundOf, layDesk, NARROW_LOOK, scaleAt, unproject, WAITING_WIDE, WIDE_LOOK, type Card, type Dot, type Frame, type Point } from "./desk.ts";
import { SetupList } from "./SetupList.tsx";
import { linkSaid, setupHeading, shortName } from "./setupWords.ts";
import { Ring } from "./Tile.tsx";

/** A picture's shape is held to this, so a very long or tall one still makes a card. */
const ASPECT = [0.1, 3] as const;

/** A drag under way: what is moved, and where it and the pointer were when it began. */
interface Gesture {
  item: number;
  place: number;
  kind: "move" | "wide";
  start: Point;
  foot: Point;
  w: number;
  at: Place[] | null;
  base: Place;
}

const circles = (dots: readonly Dot[], className?: string) => dots.map((dot, i) => <circle key={i} className={className} cx={dot.x.toFixed(1)} cy={dot.y.toFixed(1)} r={dot.r} />);

export function SetupDesk({ name, things, size = SETUP_SIZE.whole, links, onItems }: { name: string; things: InventoryItem[]; size?: number; links: boolean; onItems: (answer: ItemsAnswer) => void }) {
  const narrow = useNarrow();
  // A setup drawn smaller than whole (its size, SETUP_SIZE) is the same desk at that share of the width, its cards and
  // their names with it, so a place means the same share of its surface whatever it is drawn at.
  const whole = narrow ? NARROW_LOOK : WIDE_LOOK;
  const look = size === SETUP_SIZE.whole ? whole : { ...whole, most: whole.most * size };
  const canArrange = !narrow && !IN_DEMO;
  const howId = useId();
  const room = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const [aspects, setAspects] = useState<ReadonlyMap<number, number>>(new Map());
  const [lit, setLit] = useState<number | null>(null);
  const [frozen, setFrozen] = useState<Frame | null>(null);
  const [moving, setMoving] = useState<Card | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const arrange = useArrange(things, onItems);
  const arranging = canArrange && arrange.on;

  useLayoutEffect(() => {
    const element = room.current;
    if (element === null) return;
    const measure = () => setAvailable(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const atOf = (thing: InventoryItem): Place[] | null => (arrange.drafts.has(thing.id) ? arrange.drafts.get(thing.id)! : thing.at);
  const drawn = things.map((thing) => ({ ...thing, at: atOf(thing) }));
  const onWhole = drawn.map((thing) => ({ id: thing.id, name: shortName(thing), at: thing.at, aspect: aspects.get(thing.id) ?? null }));
  // Before the room is measured (and where nothing measures, as in a test), the desk is drawn as wide as its look allows.
  const space = available > 0 ? available * size : look.most;
  const wholeLayout = layDesk(onWhole, space, look, arranging && frozen !== null ? frozen : undefined);
  // The surface is drawn just big enough to hold its things (fitOf); while he arranges, the whole desk is, so he can
  // move a thing anywhere on it, and drags read places on the whole desk.
  const fit = arranging ? null : fitOf(onWhole);
  const layout = fit === null ? wholeLayout : layDesk(fitted(onWhole, fit), space * (fit.across[1] - fit.across[0]), fittedLook(look, fit));
  const joins = links ? drawn.flatMap((thing) => (thing.into === null ? [] : [{ item: thing.id, into: thing.into, via: thing.via }])) : [];
  const cables = cablesOf(layout, joins, look);
  const ground = groundOf(layout, look);
  const byId = new Map(drawn.map((thing) => [thing.id, thing]));
  const lights = (cable: Cable) => cable.item === lit || cable.item === moving?.item;
  // The cards back to front by their stacking, in a steady order in the page (so the focus stays on a moved one).
  const stacking = new Map(layout.cards.map((card, i) => [`${card.item}:${card.place}`, i + 1]));
  const cards = [...layout.cards].sort((a, b) => a.item - b.item || a.place - b.place);

  const begin = () => {
    setFrozen(wholeLayout.frame);
    setLit(null);
    arrange.begin();
  };
  const finish = () => {
    arrange.done();
    setFrozen(null);
  };

  const pointAt = (event: PointerEvent): Point => {
    const box = sceneRef.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const baseOf = (card: Card, at: Place[] | null): Place => at?.[card.place] ?? { across: card.across, back: card.back, wide: WAITING_WIDE };

  const press = (event: PointerEvent<HTMLLIElement>, card: Card) => {
    if (!arranging || event.button !== 0 || event.isPrimary === false) return;
    const at = atOf(byId.get(card.item)!);
    const kind = (event.target as Element).closest(".inv-desk__handle") === null ? "move" : "wide";
    gesture.current = { item: card.item, place: card.place, kind, start: pointAt(event), foot: card.foot, w: card.w, at, base: baseOf(card, at) };
    setMoving(card);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  const drag = (event: PointerEvent<HTMLLIElement>) => {
    const g = gesture.current;
    if (g === null) return;
    const point = pointAt(event);
    const { frame } = layout;
    const place =
      g.kind === "move"
        ? onDesk({ ...g.base, ...unproject(frame, { x: g.foot.x + point.x - g.start.x, y: g.foot.y + point.y - g.start.y }) })
        : onDesk({ ...g.base, wide: (g.w + 2 * (point.x - g.start.x)) / (frame.width * scaleAt(g.base.back)) });
    arrange.draft(g.item, withPlace(g.at, g.place, place));
  };
  const lift = (cancelled: boolean) => {
    const g = gesture.current;
    if (g === null) return;
    gesture.current = null;
    setMoving(null);
    if (cancelled) arrange.drop(g.item);
    else arrange.keep(g.item);
  };
  const key = (event: KeyboardEvent<HTMLLIElement>, card: Card) => {
    if (!arranging) return;
    const at = atOf(byId.get(card.item)!);
    const next = keyMove(event.key, event.shiftKey, baseOf(card, at));
    if (next === null) return;
    event.preventDefault();
    arrange.draft(card.item, withPlace(at, card.place, next));
    arrange.keep(card.item, true);
  };

  const heading = setupHeading(name);
  const waiting = drawn.filter((thing) => thing.at === null).length;
  return (
    <section className="inv__group inv-desk" aria-label={heading}>
      <div className="inv-desk__head">
        <h2 className="inv__heading">
          {heading} <span className="inv__count">{countText(things.length)}</span>
        </h2>
        {canArrange && !arranging && (
          <Button className="inv-desk__tool" onPress={begin}>
            Arrange
          </Button>
        )}
        {arranging && (
          <span className="inv-desk__tools">
            <Button className="inv-desk__tool" onPress={arrange.undo} disabled={!arrange.canUndo} focusableWhenDisabled>
              Undo
            </Button>
            <Button className="inv-desk__tool" onPress={finish}>
              Done
            </Button>
          </span>
        )}
      </div>
      {arranging && (
        <p className="inv-desk__how" id={howId}>
          Drag a thing to where it stands on the desk, or its corner to its width. Or, from the keyboard: the arrow keys move the focused thing (Shift for further), and + and − set its width.
        </p>
      )}
      {arrange.problem !== null && (
        <p className="inv-desk__problem" aria-live="polite">
          {arrange.problem}
        </p>
      )}
      <div className="inv-desk__room" ref={room}>
        <div className="inv-desk__scene" ref={sceneRef} style={{ width: layout.width, height: layout.height }} data-arranging={arranging ? "" : undefined}>
          <svg className="inv-desk__layer" width={layout.width} height={layout.height} aria-hidden="true">
            <g className="inv-desk__field">{circles(ground.field)}</g>
            <g className="inv-desk__edge">{circles(ground.edges)}</g>
            {cables
              .filter((cable) => !cable.wireless)
              .map((cable) => (
                <g key={cable.item} className={lights(cable) ? "inv-desk__cable inv-desk__cable--lit" : "inv-desk__cable"}>
                  {circles(cable.dots)}
                </g>
              ))}
            {moving !== null && <g className="inv-desk__was">{circles(ringAt(moving, narrow))}</g>}
          </svg>
          <ul className="inv-desk__cards">
            {cards.map((card) => {
              const thing = byId.get(card.item)!;
              // What a screen reader hears after its name (the strip's, or with none its whole name): which of a pair, and what it plugs into.
              const said = [card.of > 1 ? `${card.place + 1} of ${card.of}` : null, card.waiting ? "not placed yet" : null, links ? linkSaid(thing, drawn) : null].filter((part) => part !== null).join(", ");
              const isMoving = moving !== null && moving.item === card.item && moving.place === card.place;
              return (
                <li
                  key={`${card.item}:${card.place}`}
                  className={`card card--flush inv-tile inv-desk__card${look.strip === 0 ? " inv-desk__card--small" : ""}`}
                  data-lit={lit === card.item ? "" : undefined}
                  data-moving={isMoving ? "" : undefined}
                  style={{ left: card.x, top: card.y, width: card.w, height: card.h, zIndex: isMoving ? 900 : stacking.get(`${card.item}:${card.place}`) }}
                  onPointerDown={(event) => press(event, card)}
                  onPointerMove={drag}
                  onPointerUp={() => lift(false)}
                  onPointerCancel={() => lift(true)}
                  onKeyDown={(event) => key(event, card)}
                >
                  <Button
                    className="inv-desk__grip"
                    title={itemName(thing)}
                    pressed={arranging ? undefined : lit === card.item}
                    onPress={arranging ? undefined : () => setLit((now) => (now === card.item ? null : card.item))}
                    aria-describedby={arranging ? howId : undefined}
                  >
                    <Stage thing={thing} card={card} onAspect={(aspect) => setAspects((now) => (now.get(thing.id) === aspect ? now : new Map(now).set(thing.id, aspect)))} />
                    {card.lines > 0 && <span className={card.lines === 2 ? "inv-desk__name inv-desk__name--two" : "inv-desk__name"}>{shortName(thing)}</span>}
                    <span className="inv-desk__said">{look.strip > 0 ? (said === "" ? "" : `, ${said}`) : said === "" ? itemName(thing) : `${itemName(thing)}, ${said}`}</span>
                  </Button>
                  {arranging && !card.waiting && <span className="inv-desk__handle" aria-hidden="true" />}
                </li>
              );
            })}
          </ul>
          <svg className="inv-desk__layer inv-desk__layer--top" width={layout.width} height={layout.height} aria-hidden="true">
            {cables.map((cable) => (
              <g key={cable.item} className={lights(cable) ? "inv-desk__plugs inv-desk__plugs--lit" : "inv-desk__plugs"}>
                {circles(cable.plugs)}
                {cable.wireless && circles(cable.dots, "inv-desk__air")}
              </g>
            ))}
          </svg>
          {cables.flatMap((cable) =>
            cable.words === null ? [] : [
              <span key={cable.item} className="inv-desk__via" style={{ left: cable.words.x, top: cable.words.y }} aria-hidden="true">
                {cable.words.text}
              </span>,
            ],
          )}
          {layout.waitingWords !== null && (
            <span className="inv-desk__waiting" style={{ left: layout.waitingWords.x, top: layout.waitingWords.y }} aria-hidden="true">
              {waiting === 1 ? "Not placed yet" : `${countText(waiting)} not placed yet`}
              {arranging ? ": drag onto the desk" : ""}
            </span>
          )}
        </div>
      </div>
      {narrow && <SetupList things={drawn} lit={lit} links={links} />}
    </section>
  );
}

/** A ring of dots round where a moved card stood, kept until he lets it go. */
function ringAt(card: Card, narrow: boolean): Dot[] {
  return Array.from({ length: 22 }, (_, i) => {
    const angle = (i / 22) * Math.PI * 2;
    return { x: card.foot.x + Math.cos(angle) * card.w * 0.5, y: card.foot.y + Math.sin(angle) * (narrow ? 5 : 9), r: i % 2 === 0 ? 1.4 : 0.9 };
  });
}

/** A card's stage: its thing's picture whole on the white ground, its shape told once it loads; or the ring of dots. */
function Stage({ thing, card, onAspect }: { thing: InventoryItem; card: Card; onAspect: (aspect: number) => void }) {
  const [failed, setFailed] = useState(false);
  const picture = thing.picture !== null && !failed;
  return (
    <span className={`inv-tile__stage inv-desk__stage ${picture ? "inv-tile__stage--picture" : "inv-tile__stage--empty"}`} style={{ height: card.stage }}>
      {picture ? (
        <img
          className="inv-tile__picture"
          src={thing.picture!.url}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth > 0 && naturalHeight > 0) onAspect(Math.min(ASPECT[1], Math.max(ASPECT[0], naturalHeight / naturalWidth)));
          }}
          onError={() => setFailed(true)}
        />
      ) : (
        <Ring />
      )}
    </span>
  );
}
