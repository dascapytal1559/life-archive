// Sample's tab on the Events page (/life-archive/events/<its id>): a line saying where its entries are. Its controls
// come from the SDK (sdk/viewer.ts), never from a package of widgets or a role written by hand (docs/skins.md).

import { Card } from "life-archive/sdk/viewer.ts";
import { SAMPLE_NAME } from "../wire.ts";

export function SampleView() {
  return <Card title={SAMPLE_NAME}>Each entry is a card on the Events calendar, and a row of the {SAMPLE_NAME} table in Tables.</Card>;
}
