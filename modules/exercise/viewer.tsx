// Exercise's page half (sdk/viewer.ts): one aspect, Fitness (Exercise until the captain renamed it, "we're gonna change
// exercise to fitness"; the module keeps its id, exercise), and its two views: Activities, at the aspect's own address
// (viewer/ExerciseSection.tsx; an activity's page is the same view with ?activity=<id> in the address), and Bryan
// Johnson, Bryan Johnson's five pillars of exercise as a bar chart each (viewer/Pillars.tsx), once the Don't Die page
// beside Fitness. Rituals' Habits was a third tab here from 7 to 19 November 2026, its page folded into this one,
// until the captain gave Rituals its own page again ("The rituals dashboard should get its own page by the way, its own
// module"): /life-archive/rituals is its again (Habits in the rail). The core's page finds this file by its place (viewer/modules.ts) and shows
// the aspect in the rail, where its manifest puts it (package.json's lifeArchive.pages), while the module is on. The Workouts table is the server's (server/workoutsTab.ts):
// one of the tables the core's Events page lists in its Tables; its rows are the Workouts kind's cards on the Events
// calendar (calendarKind.ts, which module.ts declares too: its chip, fifth among the kinds, and its look,
// viewer/calendar.css).

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { WORKOUTS } from "./calendarKind.ts";
import { FITNESS_ICON } from "./icons.ts";
import { exerciseViews } from "./viewer/ExerciseSection.tsx";
import { pillarsViews } from "./viewer/Pillars.tsx";
import { FITNESS_ASPECT } from "./wire.ts";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [
    {
      key: FITNESS_ASPECT, label: "Fitness", icon: FITNESS_ICON,
      blurb: "Every workout from every source, newest first, with the week's totals; each with its route, heart rate and splits; and Bryan Johnson's five pillars week by week.",
    },
  ],
  views: [...exerciseViews(), ...pillarsViews()],
  calendar: [WORKOUTS],
});
