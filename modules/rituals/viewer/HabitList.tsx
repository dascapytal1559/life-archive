// The habit list's editor, on the Daily tab (HabitViews.tsx): a dialog of the seam (sdk/viewer.ts's Dialog) listing the
// owner's habits, each renamed, given or relieved of a due-by time, stopped (its past days stay; later days are not
// asked) or asked again, and a form adding one, ticked or measured in seconds (Segmented). Each change is rituals' own
// request, through the module's route (../server/habitList.ts: POST RITUALS_HABITS_API), and the list shown is the one
// rituals answers after it; a refusal is shown in rituals' own words. The habits are each person's own: nothing here
// names one.

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button, Dialog, Segmented, Toolbar, ToolbarButton } from "life-archive/sdk/viewer.ts";
import { RITUALS_HABITS_API, type HabitListAnswer, type HabitListChange, type RitualsHabit } from "../wire.ts";
import "./habits.css";

type Listed = RitualsHabit & { readonly revision?: number };

/** The list with each habit's revision, as rituals has it now (GET on the module's route). */
async function readHabitList(): Promise<HabitListAnswer> {
  const res = await fetch(RITUALS_HABITS_API, { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) return { state: "refused", reason: `${res.status} ${res.statusText}` };
  return (await res.json()) as HabitListAnswer;
}

/** A change posted to the module's route; the list after it, or rituals' refusal. */
export async function postHabitChange(change: HabitListChange): Promise<HabitListAnswer> {
  const res = await fetch(RITUALS_HABITS_API, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!res.ok) return { state: "refused", reason: `${res.status} ${res.statusText}` };
  return (await res.json()) as HabitListAnswer;
}

const MEASURES = [
  { key: "tick", label: "Tick", title: "Ticked done each day" },
  { key: "seconds", label: "Seconds", title: "The seconds it was held, each day" },
] as const;

/** One habit of the list: its name and its due-by time (each saved on Enter or leaving the field), and Stop or Ask again. */
function HabitLine({ habit, today, busy, change }: { habit: Listed; today: string; busy: boolean; change: (habit: Listed, patch: Extract<HabitListChange, { op: "change" }>["patch"]) => void }) {
  const [name, setName] = useState(habit.name);
  const [due, setDue] = useState(habit.due_by ?? "");
  const stopped = habit.until !== null && habit.until < today;
  const rename = () => {
    const next = name.trim();
    if (next && next !== habit.name) change(habit, { name: next });
    else setName(habit.name);
  };
  const setDueBy = (box: HTMLInputElement) => {
    const stored = habit.due_by ?? "";
    if (box.validity.badInput || (due !== "" && !/^\d{2}:\d{2}$/.test(due))) return setDue(stored);
    if (due !== stored) change(habit, { due_by: due || null });
  };
  return (
    <li className="hl__habit" data-stopped={stopped || undefined}>
      <input
        className="hl__name"
        aria-label={`Name of ${habit.name}`}
        value={name}
        disabled={busy}
        onChange={(event) => setName(event.target.value)}
        onBlur={rename}
        onKeyDown={(event) => event.key === "Enter" && rename()}
      />
      <span className="hl__measure">{habit.measure === "seconds" ? "Seconds" : "Tick"}</span>
      <label className="hl__due">
        <span>Due by</span>
        <input
          type="time"
          aria-label={`${habit.name} is due by`}
          value={due}
          disabled={busy}
          onChange={(event) => setDue(event.target.value)}
          onBlur={(event) => setDueBy(event.currentTarget)}
          onKeyDown={(event) => event.key === "Enter" && setDueBy(event.currentTarget)}
        />
      </label>
      <Toolbar label={`${habit.name}: stop or ask again`}>
        {stopped || habit.until !== null ? (
          <ToolbarButton touch="rare" title={habit.until ? `Stopped after ${habit.until}` : undefined} disabled={busy} onPress={() => change(habit, { until: null })}>
            Ask again
          </ToolbarButton>
        ) : (
          <ToolbarButton touch="rare" title="Stop asking it from tomorrow; its days so far stay" disabled={busy} onPress={() => change(habit, { until: today })}>
            Stop
          </ToolbarButton>
        )}
      </Toolbar>
    </li>
  );
}

/** The editor: the list, a form adding a habit, and what rituals said of the last change. */
export function HabitList({ open, habits, today, onClose, onChanged }: { open: boolean; habits: readonly Listed[]; today: string; onClose: () => void; onChanged: () => void }): ReactNode {
  const [listed, setListed] = useState<readonly Listed[] | null>(null);
  const [name, setName] = useState("");
  const [measure, setMeasure] = useState<"tick" | "seconds">("tick");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const shown = listed ?? habits;

  // Each time it opens, the list as rituals has it, with the revision each change is sent at.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void readHabitList()
      .then((answer) => live && (answer.state === "ok" ? setListed(answer.habits) : setSaid(answer.reason)))
      .catch((error: Error) => live && setSaid(error.message));
    return () => {
      live = false;
    };
  }, [open]);

  const send = async (change: HabitListChange) => {
    setBusy(true);
    setSaid(null);
    try {
      const answer = await postHabitChange(change);
      if (answer.state === "ok") {
        setListed(answer.habits);
        onChanged();
        return true;
      }
      setSaid(answer.reason);
      if (answer.state === "saved") {
        onChanged();
        return true;
      }
      return false;
    } catch (error) {
      setSaid((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    if (await send({ op: "add", name: name.trim(), measure })) setName("");
  };

  const change = (habit: Listed, patch: Extract<HabitListChange, { op: "change" }>["patch"]) => {
    // A habit's revision comes with the list as rituals answers it, read as the dialog opens.
    if (habit.revision === undefined) return setSaid("The list is still being read; try again in a moment.");
    void send({ op: "change", id: habit.id, revision: habit.revision, patch });
  };

  return (
    <Dialog open={open} label="Habits" onClose={onClose}>
      <div className="hl">
        <header className="hl__head">
          <h2>Habits</h2>
          <Button className="hl__close" label="Close" onPress={onClose}>
            ×
          </Button>
        </header>
        {shown.length === 0 ? (
          <p className="hl__none">No habits yet. Add the first one below.</p>
        ) : (
          <ul className="hl__list" aria-label="Your habits">
            {shown.map((habit) => (
              <HabitLine key={`${habit.id}/${habit.revision ?? "-"}`} habit={habit} today={today} busy={busy} change={change} />
            ))}
          </ul>
        )}
        <form className="hl__add" onSubmit={add}>
          <input className="hl__name" aria-label="New habit's name" placeholder="New habit" value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
          <Segmented label="Measured as" touch="rare" segments={MEASURES} chosen={measure} onChoose={(key) => setMeasure(key as "tick" | "seconds")} />
          <Button type="submit" className="hl__submit" disabled={busy || !name.trim()}>
            Add a habit
          </Button>
        </form>
        {said && (
          <p className="hl__said" role="status">
            {said}
          </p>
        )}
      </div>
    </Dialog>
  );
}
