import { runConnector } from "life-archive/sdk/connector.ts";
import { googleTimelineExport } from "./read.ts";

await runConnector(googleTimelineExport);
