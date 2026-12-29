// Rituals in the console (the module's page half, ../viewer.tsx): the two views of its own page, Habits in the rail
// (/life-archive/rituals), each a tab there. Both draw rituals' habits and targets a row each (dots.ts makes the
// rows). The page had been folded into two others' tabs (Daily rituals on Events, Habits on Fitness) until the captain's
// "The rituals dashboard should get its own page by the way, its own module" (19 November 2026).
//
//   Daily, the page's first tab and its own address (/life-archive/rituals): every habit on the owner's
//     list still asked (each person's own, set through Edit habits, HabitList.tsx) and the temporary checks running
//     now, such as the morning's and the evening's, together in the order they were added (dots.ts's byAdded), as their
//     whole run (RunRows.tsx): today in a column of its own at the left, then every day before it fit to the card's
//     width, a thin tick a day, yesterday beside today and the oldest at the right. Today's mark of a ticked habit is a
//     button that ticks it, or takes the tick back (../server/habitList.ts: POST RITUALS_TICK_API). A habit's or check's
//     name, when it was ever done at a known time, opens its time of day in the seam's sheet (TimeOfDay.tsx), at the
//     page's side on a desk and from its foot on a phone; the address keeps which (`?habit=<id>`), so a reload or the
//     browser's Back goes where it should. A day's tooltip on
//     the journal habit's row says when the evening's check-in was. With no habit and no check yet, it says so and
//     offers to add one. It answers to /life-archive/rituals/daily too.
//   Weekly, the second (/life-archive/rituals/weekly): the weekly targets but the fish one, as rows of dots
//     (DotRows.tsx), a week a dot, this week's progress under each name.
//
// Both read what rituals' own dashboard served (GET /life-archive/api/m/rituals/dashboard, ../wire.ts's
// RitualsDashboard): asked when the tab opens, when the browser tab comes back into view and each minute in view,
// keeping what it last had and saying so when an ask fails.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Card, dateText, Figures, Sheet, timeText, Toolbar, ToolbarButton, useSheetSide, type View } from "life-archive/sdk/viewer.ts";
import { RITUALS_DASHBOARD_API, RITUALS_TICK_API, type RitualsDashboard, type RitualsDashboardAnswer } from "../wire.ts";
import { DotLegend, DotRows } from "./DotRows.tsx";
import { HabitList } from "./HabitList.tsx";
import { RunRows } from "./RunRows.tsx";
import { byAdded, checkinHabit, checkRow, currentHabits, daySpan, DONE_MARKS, fitnessTargets, habitRow, runningChecks, targetRows, weekSlots, type DotRow } from "./dots.ts";
import { TimeOfDay } from "./TimeOfDay.tsx";
import { timesOf, type HabitTime } from "./timeOfDay.ts";
import "./dots.css";

/** When the page's figures were read, as the console writes an instant ("9 Dec 2026, 1:52 am"), from the answer's own stamp (an ISO instant). */
const updatedText = (generatedAt: string): string => {
  const at = Date.parse(generatedAt);
  return `${dateText(at)}, ${timeText(at)}`;
};

/** How often a tab asks again while it is in view. */
export const REFRESH_MS = 60_000;

/** Rituals' own page, the aspect both views sit under: its key, its address's step (/life-archive/rituals). */
export const RITUALS_ASPECT = "rituals";

/** Rituals' two views, its page's tabs in this order: Daily, the page's own address, then Weekly. */
export function ritualsViews(): View[] {
  return [
    {
      key: "rituals-daily",
      label: "Daily",
      aspects: [RITUALS_ASPECT],
      section: "daily",
      blurb: "Each daily ritual's whole run, today at the left and every day before it as a thin tick: your habits, ticked here, and the morning's and evening's checks.",
      component: () => <DailyRituals />,
    },
    {
      // rituals-fitness while it was a tab on Fitness; nothing outside the code keeps a view's key (an address keeps its
      // section, a kept rail order its pages' keys), so the key follows the page.
      key: "rituals-habits",
      label: "Weekly",
      aspects: [RITUALS_ASPECT],
      section: "weekly",
      blurb: "The weekly targets as rows of dots, a week a dot, this week's progress under each.",
      component: () => <WeeklyTargets />,
    },
  ];
}

/** The dashboard as last read, and whether the last ask failed (and why, when rituals said); `ask` reads it again now. */
interface Read {
  dashboard: RitualsDashboard | null;
  failed: string | null;
  /** The archive has never kept rituals: no store yet, nothing to show, and the first habit added makes it. */
  fresh?: boolean;
  ask?: () => void;
}

/** The dashboard, asked for on opening, on coming back into view and each minute in view; the last one had is kept. */
function useDashboard(): Read {
  const [read, setRead] = useState<Read>({ dashboard: null, failed: null });
  const asking = useRef<AbortController | null>(null);
  const owed = useRef(false);

  const ask = useCallback(() => {
    if (asking.current) {
      owed.current = true;
      return;
    }
    const abort = (asking.current = new AbortController());
    fetch(RITUALS_DASHBOARD_API, { cache: "no-store", credentials: "same-origin", signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const answer = (await res.json()) as RitualsDashboardAnswer;
        if (answer.state === "ok") setRead({ dashboard: answer.dashboard, failed: null });
        else if (answer.state === "new") setRead({ dashboard: null, failed: null, fresh: true });
        else setRead((was) => ({ ...was, failed: answer.reason }));
      })
      .catch((error: Error) => abort.signal.aborted || setRead((was) => ({ ...was, failed: error.message })))
      .finally(() => {
        if (asking.current !== abort) return;
        asking.current = null;
        if (owed.current) {
          owed.current = false;
          ask();
        }
      });
  }, []);

  useEffect(() => {
    ask();
    const every = setInterval(() => document.hidden || ask(), REFRESH_MS);
    const back = () => document.hidden || ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", back);
      asking.current?.abort();
      asking.current = null;
      owed.current = false;
    };
  }, [ask]);

  return { ...read, ask };
}

/** What the tab says while it has nothing, or above what it last had when an ask failed. */
function Frame({ read, fresh, children }: { read: Read; fresh?: () => ReactNode; children: (dashboard: RitualsDashboard) => ReactNode }) {
  if (!read.dashboard && read.fresh && fresh) return <div className="hd">{fresh()}</div>;
  if (!read.dashboard) {
    if (!read.failed) return <p className="hd__message" role="status">Loading…</p>;
    return (
      <p className="hd__message" role="status">
        Habits is unavailable: {read.failed}
      </p>
    );
  }
  return (
    <div className="hd">
      {read.failed && (
        <p className="hd__warn" role="status">
          Habits did not answer ({read.failed}). What is shown is from the last time it did.
        </p>
      )}
      {children(read.dashboard)}
    </div>
  );
}

/** Today's date where the page is, before rituals has a store to say its own (its 06:00 cutoff applied). */
const localDay = () => {
  const now = new Date(Date.now() - 6 * 3_600_000);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/** Today's ritual date, rituals' (the 06:00 cutoff applied). */
const todayOf = (dashboard: RitualsDashboard) => dashboard.attachments.active_date;

/** A tick from the tab: the habit's standing after it, or what rituals said when it refused. */
async function postTick(date: string, habit: string, done: boolean): Promise<string | null> {
  const res = await fetch(RITUALS_TICK_API, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ date, habit, done }),
  });
  if (res.ok) return null;
  const answer = (await res.json().catch(() => null)) as { error?: string } | null;
  return answer?.error ?? `${res.status} ${res.statusText}`;
}

/** The habit whose time of day the address opens (`?habit=<id>`), or none. */
const openedOf = (search: string) => new URLSearchParams(search).get("habit");

/** The address with `habit` open, or none open, the rest of it as it is. */
function habitAddress(habit: string | null): string {
  const search = new URLSearchParams(location.search);
  if (habit === null) search.delete("habit");
  else search.set("habit", habit);
  const query = search.toString();
  return `${location.pathname}${query ? `?${query}` : ""}${location.hash}`;
}

/** Which habit's time of day is open, kept in the address: opening one is a step Back undoes, closing it is not. */
function useOpenedHabit(): [string | null, (habit: string | null) => void] {
  const [opened, setOpened] = useState<string | null>(() => openedOf(location.search));
  useEffect(() => {
    const back = () => setOpened(openedOf(location.search));
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const open = useCallback((habit: string | null) => {
    const address = habitAddress(habit);
    if (address !== location.pathname + location.search + location.hash) {
      // A second habit opened over the first replaces it, so Back closes the sheet rather than walking through them.
      if (habit !== null && openedOf(location.search) === null) history.pushState(null, "", address);
      else history.replaceState(null, "", address);
    }
    setOpened(habit);
  }, []);
  return [opened, open];
}

/** The days a row was done, all it shows (today's tick among them): what its time of day says it is drawn from. */
const doneDaysOf = (row: DotRow) => [...row.dots].filter(([, dot]) => DONE_MARKS.has(dot.mark)).map(([day]) => day);

/** Habits › Daily: every habit and the temporary checks running now, in the order they were added. */
function DailyRituals() {
  const read = useDashboard();
  const [opened, open] = useOpenedHabit();
  const side = useSheetSide();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const editor = (habits: RitualsDashboard["habits"], today: string) => (
    <HabitList open={editing} habits={habits} today={today} onClose={() => setEditing(false)} onChanged={() => read.ask?.()} />
  );
  // The button that opens the habit list's editor: under the card's heading, beside what it was last updated.
  const edit = (first: boolean) => (
    <Toolbar label="Habit list">
      <ToolbarButton touch="rare" className="hd__edit" title="Add, rename, stop or ask again your habits" onPress={() => setEditing(true)}>
        {first ? "Add a habit" : "Edit habits"}
      </ToolbarButton>
    </Toolbar>
  );
  const none = (today: string, habits: RitualsDashboard["habits"] = []) => (
    <Card title="Daily check-ins">
      <p className="hd__none">No habits yet. Add the ones you want to keep, and tick them here each day.</p>
      {edit(true)}
      {editor(habits, today)}
    </Card>
  );
  return (
    <Frame read={read} fresh={() => none(localDay())}>
      {(dashboard) => {
        const today = todayOf(dashboard);
        const checks = runningChecks(dashboard.attachments);
        const habits = currentHabits(dashboard.habits, today);
        const journal = checkinHabit(dashboard.habits);
        // The span ends today: today is carved out, the run is the days before it.
        const days = daySpan(dashboard.daily, checks, today);
        // Habits and checks together, in the order they were added: the latest at the bottom.
        const rows = byAdded(
          [
            ...habits.map((habit) => habitRow(dashboard.daily, habit.id, today, { checkins: habit.id === journal, name: habit.name })),
            ...checks.map((item) => checkRow(item, today)),
          ],
          days[0]!.key,
        );
        // Today's tick habits still asked today can be ticked here; a time held is logged through rituals itself.
        const asked = (id: string) => dashboard.daily.rows.find((row) => row.date === today)?.cells[id]?.status !== "not_applicable";
        const tickable = new Set(habits.filter((habit) => habit.measure === "tick" && asked(habit.id)).map((habit) => habit.id));
        const tick = (row: DotRow, done: boolean) => {
          setSaving(row.key);
          setSaid(null);
          postTick(today, row.key, done)
            .then((refused) => setSaid(refused))
            .catch((error: Error) => setSaid(error.message))
            .finally(() => {
              setSaving(null);
              read.ask?.();
            });
        };
        if (rows.length === 0) return none(today, dashboard.habits);
        // Each row's known times: a row with none has no time of day to open.
        const times = new Map<string, HabitTime[]>(rows.map((row) => [row.key, timesOf(dashboard, row.key)]));
        const openable = new Set(rows.filter((row) => times.get(row.key)!.length > 0).map((row) => row.key));
        const shown = rows.find((row) => row.key === opened && openable.has(row.key));
        return (
          <Card
            title="Daily check-ins"
            aside={
              <span className="hd__aside">
                <span>
                  <Figures>{`Updated ${updatedText(dashboard.daily.generated_at)}`}</Figures>
                </span>
                {edit(false)}
              </span>
            }
          >
            <RunRows
              label="Daily check-ins: today, then every day before it"
              today={days.at(-1)!}
              history={days.slice(0, -1)}
              rows={rows}
              tickable={tickable}
              saving={saving}
              onTick={tick}
              openable={openable}
              opened={shown?.key ?? null}
              onOpen={(row) => open(row.key)}
            />
            {shown && (
              <Sheet open title={shown.name} part="habit-times" side={side} onClose={() => open(null)}>
                <TimeOfDay
                  key={shown.key}
                  name={shown.name}
                  times={times.get(shown.key)!}
                  doneDays={doneDaysOf(shown)}
                  dueBy={dashboard.habits.find((habit) => habit.id === shown.key)?.due_by ?? null}
                />
              </Sheet>
            )}
            {said && (
              <p className="hd__warn" role="status">
                {said}
              </p>
            )}
            {editor(dashboard.habits, today)}
          </Card>
        );
      }}
    </Frame>
  );
}

/** Habits › Weekly: the weekly targets but the fish one, a week a dot. */
function WeeklyTargets() {
  const read = useDashboard();
  return (
    <Frame read={read} fresh={() => <Card title="Weekly targets"><p className="hd__none">No weekly targets yet.</p></Card>}>
      {(dashboard) => {
        const targets = fitnessTargets(dashboard.targets);
        const current = targets.weeks.find((week) => week.current);
        return (
          <Card title="Weekly targets" aside={current ? `${current.met} of ${current.targets.length} met this week` : undefined}>
            {targets.weeks.length === 0 ? (
              <p className="hd__none">No weekly targets yet.</p>
            ) : (
              <>
                <DotRows label="Weekly targets, a week a dot" slots={weekSlots(targets)} rows={targetRows(targets)} />
                <DotLegend />
              </>
            )}
          </Card>
        );
      }}
    </Frame>
  );
}
