// The rankings module's page half (sdk/viewer.ts's defineViewer): one aspect, Rankings, its own page in the rail, and its
// one view, the boards (viewer/RankingsView.tsx: a board's rankings side by side, its tiers drawn as particles). Its mark
// is a tier list of particles: a row a tier, fewer at each tier down, the captain's artistic direction for the
// archive's pages. A board is the module's data, never a view: a new board (films, say) is one more board in its
// database, chosen on the page. The core's page finds this file by its place (viewer/modules.ts) and shows the aspect
// in the rail while the module is on.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { RankingsView } from "./viewer/RankingsView.tsx";
import { RANKINGS_ASPECT } from "./wire.ts";
import "./viewer/rankings.tokens.css";
import "./viewer/rankings.css";

export default defineViewer({
  aspects: [
    {
      key: RANKINGS_ASPECT, label: "Rankings",
      // A tier list of particles: four rows, each a tier's larger dot and then its items, four at the top down to one.
      icon: {
        viewBox: "0 0 24 24",
        body: (
          <g fill="currentColor" stroke="none">
            <circle cx="4" cy="4.5" r="1.9" /><circle cx="9.5" cy="4.5" r="1.15" /><circle cx="13.25" cy="4.5" r="1.15" /><circle cx="17" cy="4.5" r="1.15" /><circle cx="20.75" cy="4.5" r="1.15" />
            <circle cx="4" cy="9.5" r="1.7" /><circle cx="9.5" cy="9.5" r="1.05" /><circle cx="13.25" cy="9.5" r="1.05" /><circle cx="17" cy="9.5" r="1.05" />
            <circle cx="4" cy="14.5" r="1.5" /><circle cx="9.5" cy="14.5" r="0.95" /><circle cx="13.25" cy="14.5" r="0.95" />
            <circle cx="4" cy="19.5" r="1.3" /><circle cx="9.5" cy="19.5" r="0.85" />
          </g>
        ),
      },
      blurb: "Tier lists, a board each: your ranking of fish, say, beside the people you asked, S to E.",
    },
  ],
  views: [
    {
      key: "rankings-boards", label: "Boards", aspects: [RANKINGS_ASPECT], section: "boards",
      blurb: "A board's rankings side by side, best tier first; on a desk, each ranking edited in place.",
      component: () => <RankingsView />,
    },
  ],
});
