import { runConnector } from "life-archive/sdk/connector.ts";
import { callHistory } from "./read.ts";

await runConnector(callHistory);
