// An activity's Delete, at the foot of its page: one button, then one confirmation naming the activity (its date, sport
// and distance) and saying what goes, and that it is for good. Confirmed, DELETE /life-archive/api/m/exercise/activities/<id>
// (../wire.ts) removes every copy of it (../server/delete.ts); the page then goes back to the feed.
// One the archive cannot delete here (a run transcribed by hand) says why instead of offering the button.
// The confirmation is the seam's (Confirm, through sdk/viewer.ts): the rest of the page is inert while it is open, the
// focus starts on Cancel so Enter alone deletes nothing, Escape and Cancel close it, a press on the dimmed page does
// not (it cannot be undone). While the delete runs its button says so; a failure is said in it, and it stays for another
// try. Cancelled, the focus is back on Delete; deleted, on the feed the page goes back to (`focusAfter`, the page's).

import { useState } from "react";
import { Button, Confirm } from "life-archive/sdk/viewer.ts";
import { ACTIVITIES_API, type ActivityDeleted, type ActivityDetail, type DeleteActivity as DeleteBody } from "../wire.ts";
import { deleteName } from "./format.ts";
import "./delete.css";

export function DeleteActivity({ activity, onDeleted, focusAfter }: {
  activity: ActivityDetail;
  onDeleted: (deleted: ActivityDeleted) => void;
  /** Where the focus goes once the activity is deleted and its page with it (the feed's card in its place). */
  focusAfter?: () => HTMLElement | null;
}) {
  const [asking, setAsking] = useState(false);
  if (activity.cannotDelete) return <p className="ex-delete__cannot">{activity.cannotDelete}</p>;

  const remove = async () => {
    const res = await fetch(`${ACTIVITIES_API}/${encodeURIComponent(activity.id)}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ start: activity.start } satisfies DeleteBody),
    });
    const body = (await res.json().catch(() => ({}))) as ActivityDeleted & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
    onDeleted(body);
  };

  const copies = activity.alsoIn.length + 1;
  return (
    <div className="ex-delete">
      <Button className="ex-delete__button" onPress={() => setAsking(true)}>
        Delete this activity
      </Button>
      <Confirm
        open={asking}
        title={`Delete ${activity.title}?`}
        text={
          <>
            <p className="ex-delete__name">{deleteName(activity)}</p>
            <p>
              Every copy the archive keeps of it ({copies === 1 ? `its one copy, from ${activity.source}` : `${copies} copies: ${[activity.source, ...activity.alsoIn].join("; ")}`}) goes for good: its route,
              heart rate and files, with no backup taken. It cannot be undone. The archive keeps only a note that it was deleted, so Polar never brings it back.
            </p>
          </>
        }
        confirm="Delete for good"
        working="Deleting…"
        failure={(error) => `Not deleted: ${error.message}`}
        onConfirm={remove}
        onClose={() => setAsking(false)}
        focusAfter={focusAfter}
      >
        <p className="ex-delete__note">Polar Flow still has it until you delete it there.</p>
      </Confirm>
    </div>
  );
}
