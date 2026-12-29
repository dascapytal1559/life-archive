import { runConnector } from "life-archive/sdk/connector.ts";
import { garmin } from "./read.ts";

await runConnector(garmin);
