// The marks and the picking out Orbits (Orbits.tsx) shares with Orbits 3D (Orbits3D.tsx) and the City (City.tsx): who
// is picked out and the links drawn to them, which name is under the pointer and where a placed name is drawn now, a
// name's style, a ring label's box, and an aspiring friend's bubble. Here, not in Orbits.tsx, so opening Orbits 3D or the
// City loads none of Orbits' own view (catalog.ts's lazy views).

import type { CSSProperties } from "react";
import { IDENTICON_SIZE } from "../../../identicon.ts";
import { IdenticonCells } from "../Identicon.tsx";
import { type DemoModel, type DemoPerson, type Link } from "./model.ts";
import { nameGlow, type Box } from "./orbitsLayout.ts";
import { ASPIRING_NAME_GAP, type PlacedName } from "./orbitsSky.ts";
import { SWELL } from "./reachGlow.ts";
import "./orbits.css";

/**
 * Who the map picks out, lit with the people they share group chats with and
 * everyone else dimmed: the one held (whose panel is open, so they stay picked
 * out while it is, whoever the pointer passes over) as long as they are drawn,
 * else the person under the pointer. A held person filtered off the map leaves
 * it to the pointer.
 */
export function focusOf(hovered: number | null, held: number | null, drawn: (id: number) => boolean): number | null {
  return held !== null && drawn(held) ? held : hovered;
}

/**
 * Who a hold is about: whoever is held, if they are picked out (`focusId`, so
 * drawn), and everyone they share group chats with (`linked`); null, everyone,
 * with nobody held. On the Spider web only they can be named, hovered and
 * clicked, and on every view only theirs of the reach-out glows are drawn
 * (glowsOf in reachGlow.ts).
 */
export function heldOnly(held: number | null, focusId: number | null, linked: ReadonlySet<number>): ReadonlySet<number> | null {
  return held !== null && focusId === held ? new Set([held, ...linked]) : null;
}

/**
 * Whose name is at `at` (relative to the sun, px), where a name stands in
 * for its icon: the last of `names` drawn, so the one on top,
 * whose box, `pad` wider all round, holds it; else null.
 */
export function nameAt(at: { x: number; y: number }, names: ReadonlyArray<{ id: number; box: Box }>, pad = 0): number | null {
  for (let i = names.length - 1; i >= 0; i--) {
    const { id, box } = names[i];
    if (at.x >= box.left - pad && at.x <= box.right + pad && at.y >= box.top - pad && at.y <= box.bottom + pad) return id;
  }
  return null;
}

/**
 * Where a name placed for the settled zoom (`label`) is drawn now, its person at `at`: the box it was placed with, carried along with them.
 */
export function drawnBox(label: PlacedName, at: { x: number; y: number }): Box {
  const [dx, dy] = [at.x + label.dx - label.x, at.y + label.dy - label.y];
  return { left: label.left + dx, right: label.right + dx, top: label.top + dy, bottom: label.bottom + dy };
}

/**
 * The links drawn to whoever is picked out (`focus`): everyone they share a
 * group chat with, or, with `group` (the members of the group chat open in
 * their panel, the user's ask), only those of them in it.
 */
export function linksOf(links: Link[], focus: number | null, group?: readonly number[]): Link[] {
  if (focus === null) return [];
  const members = group && new Set(group);
  return links.filter((l) => {
    if (l.source !== focus && l.target !== focus) return false;
    return !members || members.has(l.source === focus ? l.target : l.source);
  });
}

/**
 * The links drawn to whoever is picked out (`focus`) on Orbits, Orbits 3D and
 * the City: while they are held (`held`, their panel open) with one of their
 * group chats open in it (`heldGroup`), only to its members (linksOf), and to
 * nobody when it is one they are unlinked from; else to everyone they share a
 * group chat with. A group chat they are not in (a stale one from the panel
 * before) is left alone.
 */
export function focusLinksOf(
  model: Pick<DemoModel, "groups" | "links">,
  focus: number | null,
  held: number | null,
  heldGroup: number | null,
): Link[] {
  const group = held === null || focus !== held ? undefined
    : model.groups.find((g) => g.id === heldGroup && (g.memberIds.includes(held) || g.unlinkedIds.includes(held)));
  if (group && !group.memberIds.includes(held!)) return [];
  return linksOf(model.links, focus, group?.memberIds);
}

/**
 * How a name is styled: filled in its person's `colour`, with their glow's
 * halo (nameGlow, `shine` of the way in) as strong as the Reach-out glow
 * `boost` says; past its halfway (`pulse`, glowLook's) it breathes between that
 * and a swell more (orbits.css), and `pulsing` says to add the class that does.
 */
export function nameStyle(colour: string, shine: number, boost: number, pulse: number): { style: CSSProperties; pulsing: boolean } {
  const rest = nameGlow(colour, shine, boost);
  if (rest === undefined || pulse <= 0) return { style: { fill: colour, filter: rest }, pulsing: false };
  const peak = nameGlow(colour, shine, boost * (1 + SWELL.halo * pulse));
  return { style: { fill: colour, filter: rest, "--glow-rest": rest, "--glow-peak": peak } as CSSProperties, pulsing: true };
}

/** A name placed on its person (`label`) moved under an aspiring friend's bubble of radius `size`, where it stays with them. */
export function underBubble(label: PlacedName, size: number): PlacedName {
  return { ...label, dy: label.dy + size + ASPIRING_NAME_GAP };
}

/**
 * An aspiring friend's marker: a thought bubble, for the conversations you have with them in your head. Their identicon
 * dim behind a dashed ring in their `colour`, as nobody on the orbits is, and two dots trailing back toward the sun.
 */
export function Bubble({ person, x, y, r, colour, opacity, layer = "", tag }: {
  person: Pick<DemoPerson, "id" | "identiconSeed" | "identiconHue">;
  /** Where it is, relative to the sun. */
  x: number;
  y: number;
  r: number;
  colour: string;
  opacity: number;
  /** What keeps its identicon's pattern id its layer's own, as Orbits' marks have (marksFor). */
  layer?: string;
  /** Whose it is, as its layer tags its marks (data-p), if it does. */
  tag?: number;
}) {
  const out = Math.hypot(x, y) || 1;
  const [ux, uy] = [x / out, y / out];
  const face = `orbits-${layer}bubble-${person.id}`;
  return (
    <g className="orbits__bubble" opacity={opacity} data-p={tag}>
      <pattern id={face} width="1" height="1" viewBox={`0 0 ${IDENTICON_SIZE} ${IDENTICON_SIZE}`} shapeRendering="crispEdges">
        <IdenticonCells seed={person.identiconSeed} hue={person.identiconHue} />
      </pattern>
      <circle cx={x - ux * (r + 7)} cy={y - uy * (r + 7)} r={r * 0.17} fill={colour} />
      <circle cx={x - ux * (r + 15)} cy={y - uy * (r + 15)} r={r * 0.1} fill={colour} />
      <circle cx={x} cy={y} r={r} fill={`url(#${face})`} opacity={0.55} />
      <circle cx={x} cy={y} r={r} fill="none" stroke={colour} strokeWidth={1.4} strokeDasharray={`${r * 0.34} ${r * 0.2}`} />
    </g>
  );
}

/** What a guide ring's label (`label`, drawn centred at `y` straight up from the sun) covers, with a little room round it. */
export function ringLabelBox(label: string, y: number): Box {
  const half = (label.length * 7) / 2 + 4;
  return { left: -half, right: half, top: y - 8, bottom: y + 6 };
}
