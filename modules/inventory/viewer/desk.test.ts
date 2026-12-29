// A setup's desk as geometry (desk.ts, deskCables.ts), on a made-up desk: a place drawn and read back is the same
// place; nearer things stand lower and larger, drawn after farther ones; a raised thing stands on its stand; a small
// thing's card is drawn wide enough for its name; things not placed wait in a row in front of the desk; the desk fits
// a phone; each wired cable is cut at the cards it joins with a plug on each, a pair's branches at a knot, a wireless
// link an arc with no plugs, and a link to a thing not drawn none; and a cable's words stand clear of the cards.

import { describe, expect, it } from "vitest";
import type { Place } from "../wire.ts";
import { cablesOf, isWireless, type Link } from "./deskCables.ts";
import { DEFAULT_TALL, fitOf, fitted, fittedLook, groundOf, inside, layDesk, NARROW_LOOK, overlap, project, unproject, WIDE_LOOK, type Box, type Card, type DeskThing } from "./desk.ts";

const spot = (across: number, back: number, wide: number, more: Partial<Place> = {}): Place[] => [{ across, back, wide, ...more }];

/** The made-up desk: a laptop at the right, a dock, a raised screen at the back, a speaker pair, a keyboard and a mouse at the front, a mic not placed yet. */
const THINGS: DeskThing[] = [
  { id: 1, name: "Samplebyte 14 M2", at: spot(0.92, 0.5, 0.14, { tall: 0.75 }), aspect: null },
  { id: 2, name: "Fictiport D9", at: spot(0.64, 0.36, 0.1, { tall: 0.5 }), aspect: null },
  { id: 3, name: "Examplevision 32 4K", at: spot(0.5, 0.1, 0.38, { up: 0.18, tall: 0.5625 }), aspect: null },
  { id: 4, name: "Sampletone S5", at: [...spot(0.19, 0.1, 0.1, { tall: 1.333 }), ...spot(0.8, 0.1, 0.1, { tall: 1.333 })], aspect: null },
  { id: 5, name: "Fictikeys K75", at: spot(0.45, 0.8, 0.3, { tall: 0.2 }), aspect: null },
  { id: 6, name: "Samplebyte glide", at: spot(0.7, 0.82, 0.055), aspect: 0.5 },
  { id: 7, name: "Examplecraft M1", at: null, aspect: null },
];

const LINKS: Link[] = [
  { item: 2, into: 1, via: "Thunderbolt 4" },
  { item: 3, into: 2, via: "DisplayPort" },
  { item: 4, into: 2, via: "3.5 mm audio" },
  { item: 5, into: 2, via: "USB" },
  { item: 6, into: 1, via: "Bluetooth" },
  { item: 7, into: 2, via: "USB" },
];

const cardOf = (cards: readonly Card[], item: number, place = 0) => cards.find((card) => card.item === item && card.place === place)!;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
/** Whether `point` is on `box`'s edge, give or take a step of the cable's sampling. */
const onEdge = (point: { x: number; y: number }, box: Box, slack = 8) =>
  point.x >= box.x - slack && point.x <= box.x + box.w + slack && point.y >= box.y - slack && point.y <= box.y + box.h + slack && !inside(point, { x: box.x + slack, y: box.y + slack, w: box.w - 2 * slack, h: box.h - 2 * slack });

describe("the desk", () => {
  const desk = layDesk(THINGS, 1200, WIDE_LOOK);

  it("draws a place where it reads back as the same place, the back edge narrower than the front", () => {
    for (const [across, back] of [[0, 0], [1, 1], [0.3, 0.7], [0.92, 0.5]] as const) {
      const read = unproject(desk.frame, project(desk.frame, across, back));
      expect(near(read.across, across) && near(read.back, back)).toBe(true);
    }
    const back = project(desk.frame, 1, 0).x - project(desk.frame, 0, 0).x;
    const front = project(desk.frame, 1, 1).x - project(desk.frame, 0, 1).x;
    expect(back / front).toBeCloseTo(0.74);
    expect(desk.frame.width).toBe(WIDE_LOOK.most);
  });

  it("draws farther things first, a nearer one lower and larger, each card's foot at its place", () => {
    const order = desk.cards.filter((card) => !card.waiting).map((card) => card.back);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const leftSpeaker = cardOf(desk.cards, 4, 0);
    const keyboard = cardOf(desk.cards, 5);
    expect(keyboard.y).toBeGreaterThan(leftSpeaker.y);
    // The same width of desk is drawn wider at the front: the keyboard's 0.3 wide against a third of the back's.
    expect(keyboard.w / (0.3 * desk.frame.width)).toBeGreaterThan(leftSpeaker.w / (0.1 * desk.frame.width) - 0.0001);
    // Each card stands on whole pixels, so its foot is where its place says to within one.
    for (const card of desk.cards.filter((one) => !one.waiting)) {
      expect(Math.abs(card.x + card.w / 2 - card.foot.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(card.y + card.h + card.lift - card.foot.y)).toBeLessThanOrEqual(1);
    }
    expect(cardOf(desk.cards, 4, 1).of).toBe(2);
  });

  it("stands a raised thing on its stand, a card its picture's shape or its place's, and a small one wide enough for its name", () => {
    const screen = cardOf(desk.cards, 3);
    expect(screen.lift).toBe(Math.round(0.18 * desk.frame.depth));
    expect(screen.stage).toBe(Math.round(screen.w * 0.5625));
    expect(cardOf(desk.cards, 6).stage).toBe(Math.round(cardOf(desk.cards, 6).w * 0.5));
    // A small card is widened to hold its name's longest word ("Samplebyte"), and a name too long for one line has two; a wide one's, one.
    expect(cardOf(desk.cards, 6).w).toBe(Math.ceil(10 * 7.2) + 20);
    expect(cardOf(desk.cards, 2).w).toBe(WIDE_LOOK.minCard);
    expect(cardOf(desk.cards, 2).lines).toBe(2);
    expect([cardOf(desk.cards, 6).lines, cardOf(desk.cards, 6).h]).toEqual([2, cardOf(desk.cards, 6).stage + WIDE_LOOK.stripTwo + 2]);
    expect([screen.lines, screen.h]).toEqual([1, screen.stage + WIDE_LOOK.strip + 2]);
    expect(layDesk(THINGS, 358, NARROW_LOOK).cards.every((card) => card.lines === 0 && card.h === card.stage + 2)).toBe(true);
    const ground = groundOf(desk, WIDE_LOOK);
    expect(ground.edges.some((dot) => near(dot.x, screen.foot.x) && dot.y > screen.y + screen.h && dot.y < screen.foot.y)).toBe(true);
    expect(ground.field).toHaveLength(11 * 4);
  });

  it("lines up what is not placed yet in front of the desk, its words over them, every card's top inside the drawing", () => {
    const mic = cardOf(desk.cards, 7);
    expect(mic.waiting).toBe(true);
    expect(mic.y).toBeGreaterThan(project(desk.frame, 0, 1).y);
    expect(mic.stage).toBe(Math.round(mic.w * DEFAULT_TALL));
    expect(desk.waitingWords).not.toBeNull();
    expect(Math.min(...desk.cards.map((card) => card.y))).toBeGreaterThanOrEqual(WIDE_LOOK.pad - 1);
    expect(desk.height).toBeGreaterThanOrEqual(mic.y + mic.h);
  });

  it("fits a phone: no card past the width it has, no names and no words", () => {
    const phone = layDesk(THINGS, 358, NARROW_LOOK);
    expect(Math.min(...phone.cards.map((card) => card.x))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...phone.cards.map((card) => card.x + card.w))).toBeLessThanOrEqual(358);
    expect(phone.width).toBeLessThanOrEqual(358);
    expect(phone.waitingWords).toBeNull();
    expect(cablesOf(phone, LINKS, NARROW_LOOK).every((cable) => cable.words === null)).toBe(true);
    const tight = layDesk([{ id: 1, name: "one", at: spot(0.01, 0.5, 0.05), aspect: null }, { id: 2, name: "two", at: spot(0.99, 0.5, 0.05), aspect: null }], 300, WIDE_LOOK);
    expect(Math.min(...tight.cards.map((card) => card.x))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...tight.cards.map((card) => card.x + card.w))).toBeLessThanOrEqual(300);
  });

  it("keeps the frame it is given while he drags, only its height growing", () => {
    const moved = layDesk(THINGS.map((thing) => (thing.id === 1 ? { ...thing, at: spot(1, 0, 0.14, { tall: 0.75 }) } : thing)), 1200, WIDE_LOOK, desk.frame);
    expect(moved.frame).toEqual(desk.frame);
  });
});

describe("the cables", () => {
  const desk = layDesk(THINGS, 1200, WIDE_LOOK);
  const cables = cablesOf(desk, LINKS, WIDE_LOOK);
  const cable = (item: number) => cables.find((one) => one.item === item)!;

  it("lays one for each link, each wired one cut at its two cards with a plug on each card's edge", () => {
    expect(cables.map((one) => one.item).sort()).toEqual([2, 3, 4, 5, 6, 7]);
    const dock = cable(2);
    expect(dock.wireless).toBe(false);
    expect(dock.plugs).toHaveLength(2);
    expect(onEdge(dock.plugs[0]!, cardOf(desk.cards, 2))).toBe(true);
    expect(onEdge(dock.plugs[1]!, cardOf(desk.cards, 1))).toBe(true);
    for (const one of cables.filter((c) => !c.wireless)) {
      const ends = [cardOf(desk.cards, one.item), cardOf(desk.cards, one.into)];
      expect(one.dots.filter((dot) => ends.some((card) => inside(dot, { x: card.x + 2, y: card.y + 2, w: card.w - 4, h: card.h - 4 })))).toEqual([]);
    }
  });

  it("gives each cable at a thing its own port, a pair's one cable branching at a knot, a wireless link an arc with no plugs", () => {
    const atDock = [3, 4, 5, 7].map((item) => cable(item).plugs.at(item === 4 ? 0 : -1)!.x);
    expect(new Set(atDock.map((x) => Math.round(x))).size).toBe(4);
    const pair = cable(4);
    expect(pair.plugs).toHaveLength(4);
    expect(pair.plugs.at(-1)!.r).toBe(WIDE_LOOK.knot);
    expect(onEdge(pair.plugs[1]!, cardOf(desk.cards, 4, 0))).toBe(true);
    expect(onEdge(pair.plugs[2]!, cardOf(desk.cards, 4, 1))).toBe(true);
    const mouse = cable(6);
    expect(mouse.wireless).toBe(true);
    expect(mouse.plugs).toEqual([]);
    expect(mouse.dots.length).toBeGreaterThan(5);
    expect(isWireless("Wi-Fi 6")).toBe(true);
    expect(isWireless("USB-C")).toBe(false);
  });

  it("lays none for a link to a thing not drawn, or to itself", () => {
    expect(cablesOf(desk, [{ item: 2, into: 99, via: "USB" }, { item: 2, into: 2, via: null }], WIDE_LOOK)).toEqual([]);
  });

  it("says each cable's words where they cover no card, when a place is clear", () => {
    const words = cables.flatMap((one) => (one.words === null ? [] : [one.words]));
    expect(words.map((one) => one.text).sort()).toEqual(["3.5 mm audio", "Bluetooth", "DisplayPort", "Thunderbolt 4", "USB", "USB"]);
    const covering = words.filter((one) => desk.cards.some((card) => overlap({ x: one.x - one.w / 2, y: one.y - one.h / 2, w: one.w, h: one.h }, card)));
    expect(covering).toEqual([]);
  });

  it("sets a cable's words beside it when nowhere on it is clear: the dock drawn close under the screen", () => {
    // The dock moved left and back, as Arrange's keys moved it on the page, until the screen's cable is too short to hold its words.
    const moved = layDesk(THINGS.map((thing) => (thing.id === 2 ? { ...thing, at: spot(0.58, 0.35, 0.1, { tall: 0.5 }) } : thing)), 1060, WIDE_LOOK);
    const words = cablesOf(moved, LINKS, WIDE_LOOK).flatMap((one) => (one.words === null ? [] : [one.words]));
    const box = (one: (typeof words)[number]) => ({ x: one.x - one.w / 2, y: one.y - one.h / 2, w: one.w, h: one.h });
    expect(words.filter((one) => moved.cards.some((card) => overlap(box(one), card))).map((one) => one.text)).toEqual([]);
    expect(words.find((one) => one.text === "DisplayPort")).toBeDefined();
  });
});

// The owner's ruling on the Setups tab: a setup's box need only be big enough to hold the things in it, no bigger.
describe("a setup's surface", () => {
  /** A made-up counter of three things side by side across the middle: 0.2 to 0.8 of a desk's width, 0.3 to 0.35 of its depth. */
  const COUNTER: DeskThing[] = [
    { id: 1, name: "Fictibrew P1", at: spot(0.3, 0.3, 0.2), aspect: 1 },
    { id: 2, name: "Samplegrind G2", at: spot(0.5, 0.3, 0.2), aspect: 1 },
    { id: 3, name: "Examplecraft E3", at: spot(0.7, 0.35, 0.2), aspect: 1 },
  ];

  it("is drawn just big enough for its things, each about the size a whole desk draws it", () => {
    const fit = fitOf(COUNTER)!;
    const counter = layDesk(fitted(COUNTER, fit), 1200, fittedLook(WIDE_LOOK, fit));
    const whole = layDesk(COUNTER, 1200, WIDE_LOOK);
    // 0.2 to 0.8 across with 0.05 either side is 0.7 of the desk's 1060 px; 0.3 to 0.35 back with 0.15 behind and 0.12
    // in front is 0.32 of its depth, 0.36 of 1060 px.
    expect(counter.frame.width).toBeCloseTo(742);
    expect(counter.frame.depth).toBe(122);
    for (const card of counter.cards) {
      const left = project(counter.frame, 0, card.back).x;
      const right = project(counter.frame, 1, card.back).x;
      expect(card.foot.x > left && card.foot.x < right).toBe(true);
      // A fitted surface recedes as much as a whole desk does, so here a card is within a tenth of its size on the whole desk.
      expect(Math.abs(card.w / cardOf(whole.cards, card.item).w - 1)).toBeLessThan(0.1);
    }
  });

  it("is the whole desk while nothing in it is placed", () => {
    expect(fitOf([{ id: 1, name: "Fictibrew P1", at: null, aspect: null }])).toBeNull();
  });
});
