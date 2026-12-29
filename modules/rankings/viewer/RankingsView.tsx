// The Rankings page's one view (/life-archive/rankings): a board's rankings side by side (Board.tsx), the board open
// named in the address (`?board=fish`, the first board without it), with a choice of board above it once there is more
// than one. On a desk each ranking has Edit and the board has Add a ranking, which open the sheet at the page's side
// (Editor.tsx), the board beside it following each choice as it is kept; on a phone, and in the static demo, which
// writes nothing, the page only reads.

import { useReducer, useState } from "react";
import { Button, Card, consolePath, IN_DEMO, openAddress, Segmented, Sheet, useNarrow, useSheetSide } from "life-archive/sdk/viewer.ts";
import { foldName, RANKINGS_ASPECT, rankerWhose, type RankingsAnswer } from "../wire.ts";
import { useBoardKey, useRankings } from "./answer.ts";
import { Board } from "./Board.tsx";
import { AddRanking, pageWrites, RankingEditor, useNoteHeld } from "./Editor.tsx";

/** What the sheet holds, on the board it was opened on: a ranker's ranking to edit, or the form that begins one; null while it is closed. */
type Open = { readonly board: string } & ({ readonly edit: number } | { readonly add: true });

export function RankingsView() {
  const { answer, problem, replace } = useRankings();
  const key = useBoardKey();
  const narrow = useNarrow();
  const side = useSheetSide();
  const noteHeld = useNoteHeld();
  const [opened, setOpen] = useState<Open | null>(null);
  const [, drawAgain] = useReducer((times: number) => times + 1, 0);
  const [writing] = useState(() => pageWrites(drawAgain));
  if (problem) return <p className="viewer__message">The rankings are unavailable: {problem}</p>;
  if (!answer) return <p className="viewer__message">Loading…</p>;
  if (answer.boards.length === 0) {
    return <p className="viewer__message">No boards yet: make one with `npm run archive -- rankings add-board fish --name Fish`.</p>;
  }
  const board = answer.boards.find((one) => one.key === key) ?? answer.boards[0]!;
  const writes = !narrow && !IN_DEMO;
  // A sheet opened on another board (Back or Forward in the browser) is not this board's: closed here.
  const open = opened?.board === board.key ? opened : null;
  const editing = open !== null && "edit" in open ? board.rankings.find((ranking) => ranking.ranker.id === open.edit) : undefined;
  const begun = (next: RankingsAnswer, name: string | null) => {
    replace(next);
    const shown = next.boards.find((one) => one.key === board.key);
    const ranking = shown?.rankings.find((one) => (name === null ? one.ranker.name === null : one.ranker.name !== null && foldName(one.ranker.name) === foldName(name)));
    setOpen(ranking ? { board: board.key, edit: ranking.ranker.id } : null);
  };
  return (
    <>
      {answer.boards.length > 1 && (
        <div className="rk-boards">
          <Segmented
            label="Board"
            segments={answer.boards.map((one) => ({ key: one.key, label: one.name }))}
            chosen={board.key}
            onChoose={(chosen) => {
              setOpen(null);
              openAddress(`${consolePath(RANKINGS_ASPECT)}?board=${chosen}`);
            }}
          />
        </div>
      )}
      <Card
        title={board.name}
        className="rk-card"
        aside={
          writes && (
            <Button className="rk-button" touch="rare" onPress={() => setOpen({ board: board.key, add: true })}>
              Add a ranking
            </Button>
          )
        }
      >
        {board.rankings.length === 0 ? (
          <p className="rk-empty">Nobody has ranked {board.name} yet.</p>
        ) : (
          <Board board={board} onEdit={writes ? (ranker) => setOpen({ board: board.key, edit: ranker }) : undefined} />
        )}
      </Card>
      {writes && (
        <Sheet
          open={open !== null}
          title={editing ? `${editing.ranker.name === null ? "Your" : rankerWhose(editing.ranker)} ranking of ${board.name}` : `A ranking of ${board.name}`}
          side={side}
          onClose={() => setOpen(null)}
          holdEscape={noteHeld}
          part="rk-sheet"
        >
          {editing ? <RankingEditor key={`${board.key} ${editing.ranker.id}`} board={board} ranking={editing} writes={writing} onAnswer={replace} /> : open !== null && <AddRanking board={board} writes={writing} onBegun={begun} />}
        </Sheet>
      )}
    </>
  );
}
