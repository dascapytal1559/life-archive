// The location history's page half (sdk/viewer.ts's defineViewer): one aspect, Location, and its one view, the days on
// a map (viewer/LocationPage.tsx), at the aspect's own address. The core's page finds this file by its place
// (viewer/modules.ts) and shows the aspect in the rail, where its manifest puts it (package.json's lifeArchive.pages),
// while the module is on. Its kind on the Events calendar is Walked? (calendarKind.ts): the walks his phone is
// not sure of, drawn as questions (viewer/calendar.css). Under a walk of his in the Workouts drawer it draws where he
// stopped, to name at a desk (`alongside`, viewer/Stops.tsx).

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { ASKED } from "./calendarKind.ts";
import { LOCATION_ICON } from "./icons.ts";
import { LocationPage } from "./viewer/LocationPage.tsx";
import { WalkStops } from "./viewer/Stops.tsx";
import { LOCATION_ASPECT } from "./wire.ts";
import "./viewer/calendar.css";

export default defineViewer({
  aspects: [
    {
      key: LOCATION_ASPECT, label: "Location", icon: LOCATION_ICON,
      blurb: "Where you were, as Google Maps' Timeline inferred it and as your iPhone's own recorder sent it: a day at a time on the map kept on this Mac, each of Google's visits and trips with its mode and confidence, the gaps in its path points, and the recorder's points and visits, with the trips between them, as a layer of their own.",
    },
  ],
  views: [
    {
      key: "location-timeline", label: "Timeline", aspects: [LOCATION_ASPECT], section: "timeline",
      blurb: "One archive day at a time: its visits and trips on the map, each with its details, and the path points' coverage across every export.",
      component: () => <LocationPage />,
    },
  ],
  calendar: [ASKED],
  alongside: { entry: (at) => <WalkStops {...at} /> },
});
