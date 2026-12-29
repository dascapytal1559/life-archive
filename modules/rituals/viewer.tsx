// Rituals' page half (sdk/viewer.ts): a page of its own, Habits in the rail (/life-archive/rituals), by the captain's
// word of 19 November 2026, "The rituals dashboard should get its own page by the way, its own module", with its two
// tabs (viewer/HabitViews.tsx): Daily, the page's own address, every habit on the owner's own list (ticked there, and
// set through its Edit habits) and the temporary checks running now, today at the left and then every day before it
// fit to the width; and Weekly (/life-archive/rituals/weekly), the weekly targets but the fish one, a week a dot.
// Its place in the rail is its manifest's (package.json's lifeArchive.pages). The page had been folded away before, by
// his word at the time ("we're gonna fold the rituals page into exercise and we're gonna change exercise to fitness"):
// Daily rituals a tab on the core's Events page and Habits (now Weekly) one on the exercise module's Fitness page, the old Rituals
// address one of Fitness's former keys. Leaning on another module's page, Rituals could not be shown where Fitness was
// not on (a view under a page that is not there is refused, and a page half is taken whole), so it has its own again
// and leans on no other module's page. The core's page finds this file by its place (viewer/modules.ts) and shows
// the page while the module is on. The Rituals table, of each habit done, is the
// server's (server/habitsTab.ts): one of the tables the core's Events page lists in its Tables. Its rows are the
// Rituals kind's cards on the Events calendar (calendarKind.ts, which module.ts declares too), each a line at its time
// on the day and in the week: its chip, sixth among the kinds, and its look (viewer/calendar.css).

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { RITUALS_ICON } from "./icons.ts";
import { RITUALS_ASPECT, ritualsViews } from "./viewer/HabitViews.tsx";
import { RITUALS } from "./calendarKind.ts";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [
    {
      key: RITUALS_ASPECT, label: "Habits", icon: RITUALS_ICON,
      blurb: "Your daily habits, ticked here each day, with the morning's and evening's checks, each habit's whole run, and the weekly targets as rows of dots.",
    },
  ],
  views: ritualsViews(),
  calendar: [RITUALS],
});
