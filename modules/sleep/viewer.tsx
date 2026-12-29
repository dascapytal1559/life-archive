// The sleep module's page half (sdk/viewer.ts's defineViewer): one aspect, Sleep, its own page in the rail (where its
// manifest puts it, package.json's lifeArchive.pages: after the Medical record), and its two views: Nights, at the
// aspect's own address (viewer/Nights.tsx: the newest fortnight, the newest nights stage by stage, and every night), and
// Trends (viewer/Trends.tsx: the nights over weeks or months). Its mark is a crescent moon of particles, the captain's
// artistic direction for the archive's pages. And the Sleep kind on the Events calendar (calendarKind.ts, which
// module.ts declares too: each night's In bed, sleep and Out of bed), with its look (viewer/calendar.css). The core's page finds this
// file by its place (viewer/modules.ts) and shows the aspect in the rail while the module is on.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { SLEEP_CALENDAR } from "./calendarKind.ts";
import { NightsView } from "./viewer/Nights.tsx";
import { TrendsView } from "./viewer/Trends.tsx";
import { SLEEP_ASPECT } from "./wire.ts";
import "./viewer/sleep.tokens.css";
import "./viewer/sleep.css";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [
    {
      key: SLEEP_ASPECT, label: "Sleep",
      // A crescent moon filled with particles (a grid of dots inside one circle and outside another), two stars in its hollow.
      icon: {
        viewBox: "0 0 24 24",
        body: (
          <g fill="currentColor" stroke="none">
            <circle cx="10.75" cy="4.17" r="0.8" /><circle cx="7" cy="6.33" r="0.8" /><circle cx="9.5" cy="6.33" r="1.05" /><circle cx="5.75" cy="8.5" r="0.8" /><circle cx="8.25" cy="8.5" r="1.05" /><circle cx="4.5" cy="10.66" r="0.8" />
            <circle cx="7" cy="10.66" r="1.05" /><circle cx="9.5" cy="10.66" r="1.05" /><circle cx="5.75" cy="12.82" r="1.05" /><circle cx="8.25" cy="12.82" r="1.05" /><circle cx="4.5" cy="14.99" r="0.8" /><circle cx="7" cy="14.99" r="1.05" />
            <circle cx="9.5" cy="14.99" r="1.05" /><circle cx="12" cy="14.99" r="1.05" /><circle cx="5.75" cy="17.15" r="0.8" /><circle cx="8.25" cy="17.15" r="1.05" /><circle cx="10.75" cy="17.15" r="1.05" /><circle cx="13.25" cy="17.15" r="1.05" />
            <circle cx="15.75" cy="17.15" r="1.05" /><circle cx="18.25" cy="17.15" r="0.8" /><circle cx="9.5" cy="19.32" r="0.8" /><circle cx="12" cy="19.32" r="0.8" /><circle cx="14.5" cy="19.32" r="0.8" />
            <circle cx="18" cy="5" r="0.9" /><circle cx="20.6" cy="10" r="0.7" />
          </g>
        ),
      },
      blurb: "Every night a sleep tracker recorded: when you went to bed, fell asleep, woke and got up, the stages, heart rate and HRV, night by night and over weeks and months.",
    },
  ],
  views: [
    {
      key: "sleep-nights", label: "Nights", aspects: [SLEEP_ASPECT], section: "nights",
      blurb: "The last fortnight on average, the newest nights stage by stage, and every night with its times and vitals.",
      component: () => <NightsView />,
    },
    {
      key: "sleep-trends", label: "Trends", aspects: [SLEEP_ASPECT], section: "trends",
      blurb: "The nights over weeks or months: hours asleep, when you went to bed and woke, the lowest heart rate and HRV.",
      component: () => <TrendsView />,
    },
  ],
  calendar: [SLEEP_CALENDAR],
});
