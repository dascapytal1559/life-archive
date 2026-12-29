import { runConnector } from "life-archive/sdk/connector.ts";
import { signalExport } from "./read.ts";

await runConnector(signalExport);
