// A board drawn: its rankings side by side, a column each (the owner's first), its tiers down the side, best first, each
// tier's mark a dot-matrix of particles lit in the accent at the top and fading tier by tier; in each ranking's cell of a
// tier its items, in the order told, each with the two tiers it was torn between ("A/B") and its few words when it has
// them; and under the tiers, the items a ranking has not placed yet. The pointer on an item lights it in every column,
// so where the other put it is found at a glance. On a desk (never on a phone, never in the demo) each column's head has
// Edit, which the page opens the editor for.

import { useState, type CSSProperties } from "react";
import { Button, dateText } from "life-archive/sdk/viewer.ts";
import { dayStart } from "life-archive/sdk/wire.ts";
import { rankerName, rankerWhose, tierMark, type BoardShown, type RankingShown } from "../wire.ts";
import { dotsOf } from "./dots.ts";

/** A tier's mark: its letters as particles, read out as the tier; plain type for a tier no letters draw. */
export function TierMark({ tier }: { tier: string }) {
  const drawn = dotsOf(tier);
  if (drawn === null) return <span className="rk-mark rk-mark--text">{tier}</span>;
  return (
    <svg className="rk-mark" viewBox={`0 0 ${drawn.width} ${drawn.height}`} role="img" aria-label={`Tier ${tier}`} style={{ "--rk-dots": drawn.width } as CSSProperties}>
      {drawn.dots.map((dot) => (
        <circle key={`${dot.x}.${dot.y}`} className={dot.lit ? "rk-dot rk-dot--lit" : "rk-dot"} cx={dot.x + 0.5} cy={dot.y + 0.5} r={dot.lit ? 0.4 : 0.2} />
      ))}
    </svg>
  );
}

/** "4 Dec 2026", the day a ranking was ranked. */
export const rankedText = (day: string): string => dateText(dayStart(day));

interface Props {
  board: BoardShown;
  /** Each column's Edit, on a desk: asked to open the editor for the ranker; none where nothing is written. */
  onEdit?: (ranker: number) => void;
}

export function Board({ board, onEdit }: Props) {
  const [lit, setLit] = useState<number | null>(null);
  const names = new Map(board.items.map((item) => [item.id, item.name]));
  const unranked = (ranking: RankingShown) => board.items.filter((item) => !ranking.places.some((place) => place.item === item.id));
  const anyUnranked = board.rankings.some((ranking) => unranked(ranking).length > 0);
  // The fade's step for each tier: 0 for the best, 1 for the worst.
  const step = (at: number) => (board.tiers.length > 1 ? at / (board.tiers.length - 1) : 0);
  const chip = (item: number, mark: string | null, note: string | null, ranking: RankingShown) => (
    <li
      key={item}
      className="rk-chip"
      data-lit={lit === item ? "" : undefined}
      onPointerEnter={() => setLit(item)}
      onPointerLeave={() => setLit((was) => (was === item ? null : was))}
    >
      <span className="rk-chip__name">{names.get(item)}</span>
      {mark !== null && (
        <span className="rk-chip__torn" title={`Torn between ${mark.replace("/", " and ")} in ${rankerWhose(ranking.ranker)} ranking`}>
          {mark}
        </span>
      )}
      {note !== null && <span className="rk-chip__note">{note}</span>}
    </li>
  );
  return (
    <div className="rk-board" style={{ "--rk-rankings": board.rankings.length } as CSSProperties} role="list" aria-label={`${board.name}, ${board.rankings.map((ranking) => rankerName(ranking.ranker)).join(" and ")} side by side`}>
      <div className="rk-board__head" role="listitem">
        <span className="rk-board__corner" aria-hidden="true" />
        {board.rankings.map((ranking) => (
          <div key={ranking.ranker.id} className="rk-who">
            <span className="rk-who__name">{rankerName(ranking.ranker)}</span>
            <span className="rk-who__day">{rankedText(ranking.day)}</span>
            {onEdit && (
              <Button className="rk-button rk-who__edit" touch="rare" label={`Edit ${rankerWhose(ranking.ranker)} ranking`} onPress={() => onEdit(ranking.ranker.id)}>
                Edit
              </Button>
            )}
          </div>
        ))}
      </div>
      {board.tiers.map((tier, at) => (
        <div key={tier} className="rk-tier" role="listitem" style={{ "--rk-step": step(at) } as CSSProperties}>
          <div className="rk-tier__mark">
            <TierMark tier={tier} />
          </div>
          {board.rankings.map((ranking) => {
            const placed = ranking.places.filter((place) => place.tier === tier);
            return (
              <ul key={ranking.ranker.id} className="rk-tier__cell" aria-label={`${rankerName(ranking.ranker)}, tier ${tier}${placed.length === 0 ? ": none" : ""}`}>
                {placed.map((place) => chip(place.item, place.between === null ? null : tierMark(board.tiers, place), place.note, ranking))}
              </ul>
            );
          })}
        </div>
      ))}
      {anyUnranked && (
        <div className="rk-board__caption" aria-hidden="true">
          Not ranked yet
        </div>
      )}
      {anyUnranked && (
        <div className="rk-tier rk-tier--unranked" role="listitem">
          <span className="rk-tier__mark" aria-hidden="true" />
          {board.rankings.map((ranking) => (
            <ul key={ranking.ranker.id} className="rk-tier__cell" aria-label={`${rankerName(ranking.ranker)}, not ranked yet`}>
              {unranked(ranking).map((item) => chip(item.id, null, null, ranking))}
            </ul>
          ))}
        </div>
      )}
    </div>
  );
}
