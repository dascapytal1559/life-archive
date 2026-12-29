import { runConnector } from "life-archive/sdk/connector.ts";
import { eightSleep } from "./read.ts";

await runConnector(eightSleep);
