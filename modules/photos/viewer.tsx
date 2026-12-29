// The photos module's page half (sdk/viewer.ts): the Photos aspect and its view, the Cloud (viewer/PhotosSection.tsx),
// which draws every photo of the library as a particle and reads the module's routes. Which photos an event holds is
// the day reconcile's (modules/reconcile/viewer.tsx). The core's page finds this file by its place (viewer/modules.ts) and shows the aspect in the rail while the module is
// on; the rail's own order (registry.ts's RAIL) does not name it, so it follows the pages it does.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { PHOTOS_ASPECT, photosViews } from "./viewer/PhotosSection.tsx";

export default defineViewer({
  aspects: [
    {
      key: PHOTOS_ASPECT, label: "Photos",
      // A few particles gathered round one: the Cloud in small.
      icon: {
        viewBox: "0 0 24 24",
        body: (
          <g fill="currentColor" stroke="none">
            <circle cx="12" cy="12" r="2.4" />
            <circle cx="5" cy="7" r="1.4" /><circle cx="19" cy="6" r="1.4" /><circle cx="18.5" cy="17.5" r="1.4" /><circle cx="6" cy="18" r="1.4" />
            <circle cx="12" cy="3.6" r="1" /><circle cx="12" cy="20.4" r="1" />
          </g>
        ),
      },
      blurb: "Every photo of the Photos library as a cloud of particles, each one a photo: by the years, on a globe, or by colour.",
    },
  ],
  views: photosViews(),
});
