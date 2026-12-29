// The gift cards module's page half (sdk/viewer.ts's defineViewer): the Gift Cards aspect and its three views, each the
// vault's app at that page (viewer/VaultFrame.tsx), or in the static demo the made-up preview (viewer/DemoPreview.tsx).

import { defineViewer, IN_DEMO } from "life-archive/sdk/viewer.ts";
import { DemoPreview } from "./viewer/DemoPreview.tsx";
import { VaultFrame } from "./viewer/VaultFrame.tsx";
import { GIFT_CARDS } from "./wire.ts";

/** The vault app's pages, its own names for them in its addresses. */
const VAULT_PAGES: readonly { section: string; label: string; blurb: string }[] = [
  { section: "active", label: "Active", blurb: "The cards with something left to spend: balances, expiry and where each is redeemed." },
  { section: "archive", label: "Used & Expired", blurb: "The cards used up or past their expiry." },
  { section: "activity", label: "Activity", blurb: "Every card added and every spend, newest first." },
];

export default defineViewer({
  aspects: [
    {
      key: GIFT_CARDS, label: "Gift Cards",
      // A wrapped card: its ribbon down and across, tied in a bow above the top edge.
      icon: { path: "M3 8.5h18V20H3zM3 13h18M9 8.5V20M9 8.5C7.5 8.5 5.5 7.7 5.5 6S7.8 3.6 9 8.5C10.2 3.6 12.5 4.3 12.5 6S10.5 8.5 9 8.5" },
      blurb: "Gift cards and vouchers from your vault: what is left to spend, what is used and every spend.",
    },
  ],
  views: VAULT_PAGES.map((page) => ({
    key: `${GIFT_CARDS}-${page.section}`,
    label: page.label,
    aspects: [GIFT_CARDS],
    section: page.section,
    blurb: page.blurb,
    // The frame takes the whole area; the demo's preview is a page to read, so it is laid as any other.
    fill: !IN_DEMO,
    component: () => (IN_DEMO ? <DemoPreview section={page.section} /> : <VaultFrame section={page.section} title={`Gift card vault: ${page.label}`} />),
  })),
});
