import { runConnector } from "life-archive/sdk/connector.ts";
import { googleCalendar } from "./read.ts";

await runConnector(googleCalendar);
