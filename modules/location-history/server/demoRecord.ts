// The location history's part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder): every answer the
// Location page can ask of the made-up exports and recorder events, asked beforehand, as every question of it is known
// once the days are: the timeline, and each of its days. Its maps are not kept: a map is the exercise module's to keep on
// this Mac, and the made-up town has none cut for it, so the demo's page draws each day's places and paths without one,
// as an archive with no map kept does. Run over the testing data alone.

import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { dayUrl, TIMELINE_API, type TimelineAnswer } from "../wire.ts";

export async function recordLocation(recorder: DemoRecorder): Promise<void> {
  const timeline = await recorder.json<TimelineAnswer>(TIMELINE_API);
  await Promise.all(timeline.days.map(({ day }) => recorder.json(dayUrl(day))));
}
