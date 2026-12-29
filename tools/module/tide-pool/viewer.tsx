// The tide pool's page half (the SDK's defineViewer, imported by the SDK's name): a tab on the Events page. Made up.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { TIDE_POOL, TIDE_POOL_NAME } from "./wire.ts";

/** Its tab: the pool's name, and nothing found yet. */
export const PoolView = () => (
  <section>
    <h2>{TIDE_POOL_NAME}</h2>
    <p>Nothing found yet.</p>
  </section>
);

export default defineViewer({
  aspects: [],
  views: [{ key: TIDE_POOL, label: TIDE_POOL_NAME, aspects: ["events"], section: TIDE_POOL, blurb: "What was found in the tide pool.", component: PoolView }],
});
