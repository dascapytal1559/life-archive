import { runConnector } from "life-archive/sdk/connector.ts";
import { eightSleepExport } from "./read.ts";

await runConnector(eightSleepExport);
